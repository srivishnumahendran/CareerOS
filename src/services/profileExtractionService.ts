import { GoogleGenAI, Type } from "@google/genai";
import { getServerConfig } from "../server/config.ts";
import { getGeminiClient } from "./gemini.ts";
import { withTimeout } from "./asyncUtils.ts";
import { PROFILE_EXTRACTION_SYSTEM_INSTRUCTION } from "../prompts/profileExtractionPrompt.ts";
import {
  ProposedProfileExtractionSchema,
  type ProposedProfileExtraction,
} from "../types/extraction.ts";
import {
  type ProfileDraft,
  type ProfileCompletenessReport,
  type UserTurn,
  type ProfileCategory,
} from "../types/profile.ts";
import {
  EligibleConfirmedNoneCategory,
  ELIGIBLE_CONFIRMED_NONE_CATEGORIES,
} from "../types/profile.ts";
import {
  createUserSession,
  getUserSession,
  addUserTurn,
  applyExtractedFacts,
  calculateProfileCompleteness,
} from "./profileService.ts";

/**
 * Detects explicit statements of absence across all eligible categories in raw text.
 */
export function detectConfirmedAbsences(text: string): EligibleConfirmedNoneCategory[] {
  const lower = text.toLowerCase();
  const absences: EligibleConfirmedNoneCategory[] = [];

  // Experience absence
  if (
    /no\s+(?:(?:other|more|further|additional|professional|commercial|formal|work|prior|relevant|direct)\s+)*experience/i.test(lower) ||
    /never\s+worked/i.test(lower) ||
    /no\s+(?:work\s+)?employment/i.test(lower) ||
    /haven't\s+worked/i.test(lower) ||
    /haven't\s+got\s+any\s+(?:work\s+)?experience/i.test(lower) ||
    /don't\s+have\s+(?:any\s+)?(?:(?:professional|commercial|formal|work|prior|relevant|direct)\s+)*experience/i.test(lower) ||
    /no\s+internship/i.test(lower) ||
    /zero\s+(?:years?\s+of\s+)?work\s+experience/i.test(lower)
  ) {
    absences.push("experience");
  }

  // Achievements absence
  if (
    /no\s+(?:(?:other|more|further|additional|formal|major|extra)\s+)*achievements(?:\s+to\s+add)?/i.test(lower) ||
    /don't\s+have\s+any\s+(?:formal\s+|major\s+|extra\s+)?achievements/i.test(lower) ||
    /haven't\s+got\s+any\s+achievements/i.test(lower) ||
    /no\s+(?:(?:other|more|further|additional)\s+)?awards/i.test(lower) ||
    /no\s+honors/i.test(lower) ||
    /no\s+hackathons/i.test(lower) ||
    /haven't\s+won\s+any\s+awards/i.test(lower) ||
    /no\s+extra\s+achievements/i.test(lower)
  ) {
    absences.push("achievements");
  }

  // Projects absence
  if (
    /no\s+(?:(?:other|more|further|additional|personal|academic|technical|side|formal)\s+)*projects/i.test(lower) ||
    /haven't\s+(?:built|done|completed)\s+any\s+projects/i.test(lower) ||
    /don't\s+have\s+any\s+projects/i.test(lower) ||
    /no\s+projects\s+to\s+add/i.test(lower)
  ) {
    absences.push("projects");
  }

  // Education absence
  if (
    /no\s+(?:(?:other|more|further|additional|formal|higher|university|college|degree)\s+)*education/i.test(lower) ||
    /no\s+degree/i.test(lower) ||
    /don't\s+have\s+(?:a\s+)?degree/i.test(lower)
  ) {
    absences.push("education");
  }

  // Skills absence
  if (
    /no\s+(?:(?:other|more|further|additional|technical|programming|coding|specialized)\s+)*skills/i.test(lower) ||
    /don't\s+have\s+any\s+(?:technical\s+)?skills/i.test(lower)
  ) {
    absences.push("skills");
  }

  return absences;
}


/**
 * Returns true only for a short, explicit "none" response whose meaning depends on
 * the category the agent just asked about. Category-specific statements such as
 * "no experience" are intentionally excluded and are handled by
 * detectConfirmedAbsences instead.
 */
export function isGenericExplicitNoneResponse(text: string): boolean {
  const normalized = String(text || "")
    .toLowerCase()
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return /^(?:no|none|nothing|nope|n\/a|not applicable|i have none|i have nothing|i don't have any|i do not have any|i don't have anything|i do not have anything|nothing to add|none to add|i have none to add|i don't have any to add|i do not have any to add)$/.test(
    normalized
  );
}

/**
 * Deterministically enriches a follow-up extraction using the category the agent
 * actually asked about. This is intentionally conservative: it only preserves
 * literal content from the same user turn and never expands it to inferred facts.
 *
 * It solves two common interactive cases:
 * 1. A short contextual absence such as "I have none" after an Education or
 *    Achievements question.
 * 2. A concise answer such as "Python, SQL" or "Data Analyst" that may not match
 *    the general introduction-style regexes.
 */
export function enrichExtractionFromFollowUpContext(
  rawText: string,
  contextCategory: ProfileCategory | undefined,
  extraction: ProposedProfileExtraction
): ProposedProfileExtraction {
  const result: ProposedProfileExtraction = {
    ...extraction,
    confirmed_absence: [...(extraction.confirmed_absence || [])],
  };

  const text = String(rawText || "").trim();
  if (!text) return result;

  // Preserve technologies as explicit skills whenever the SAME user turn literally says
  // they built/developed/created/worked on a project using those technologies.
  // This must run even when there is no current agent context category (for example, a
  // single multi-evidence follow-up turn that resolves several categories at once).
  // We intentionally source the technologies only from project facts already extracted
  // from this same raw turn, so unrelated job requirements can never become skills.
  if (/\b(?:built|developed|created|worked on)\b[\s\S]*\busing\b/i.test(text)) {
    const explicitProjectTechnologies = (result.projects || [])
      .flatMap((project) => project.technologies || [])
      .map((technology) => technology.trim())
      .filter(Boolean);

    if (explicitProjectTechnologies.length) {
      const mergedSkills = new Map<string, { name: string }>();
      for (const skill of result.skills || []) {
        const name = skill.name.trim();
        if (name) mergedSkills.set(name.toLowerCase(), { name });
      }
      for (const technology of explicitProjectTechnologies) {
        mergedSkills.set(technology.toLowerCase(), { name: technology });
      }
      result.skills = Array.from(mergedSkills.values());
    }
  }

  // The remainder of this function uses the category the agent just asked about to
  // interpret short contextual answers such as "I have none" or "Python, SQL".
  // Multi-evidence preservation above does not depend on that context.
  if (!contextCategory) return result;

  const explicitAbsences = new Set<EligibleConfirmedNoneCategory>(
    result.confirmed_absence || []
  );

  // Only map a generic "none" answer to the category that was actually asked.
  // Never reinterpret a category-specific answer (e.g. "no experience") as
  // absence of another category such as Education.
  if (isGenericExplicitNoneResponse(text)) {
    // The text itself names no category, so any category-specific absence proposed
    // by the model would be an inference. Use only the dialogue context.
    explicitAbsences.clear();
    if (
      ELIGIBLE_CONFIRMED_NONE_CATEGORIES.includes(
        contextCategory as EligibleConfirmedNoneCategory
      )
    ) {
      explicitAbsences.add(contextCategory as EligibleConfirmedNoneCategory);
    }
    return { confirmed_absence: Array.from(explicitAbsences) };
  }

  // If the user explicitly resolved some *other* category, do not force their
  // answer into the category that happened to be asked.
  if (explicitAbsences.size > 0) {
    result.confirmed_absence = Array.from(explicitAbsences);
    return result;
  }

  const clean = (value?: string) => value?.trim().replace(/\s+/g, " ");
  const stripTerminal = (value: string) => value.replace(/[.!?]+$/g, "").trim();

  switch (contextCategory) {
    case "contact_details": {
      if (!result.contact_details) {
        const email = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/)?.[1];
        // "My name is X" is explicit. A bare reply counts as a name only if it looks like one
        // (1-4 capitalised words, none a common reply word). Observed live: the reply
        // "That is everything." was stored as the candidate's name and printed on the CV.
        const explicitName = text.match(/^my name is\s+([A-Za-z][A-Za-z .'-]{1,79}?)\.?$/i)?.[1];
        const bare = stripTerminal(text);
        const words = bare.split(/\s+/);
        const REPLY_WORDS = /^(?:that|this|is|it|everything|nothing|none|no|yes|sure|ok|okay|thanks|thank|you|i|i'd|i'm|rather|not|say|skip|n\/a|na|all|done|fine|later|prefer)$/i;
        const looksLikeName =
          words.length >= 1 && words.length <= 4 &&
          words.every((w) => /^[A-Z][A-Za-z'-]*$/.test(w) && !REPLY_WORDS.test(w));
        const named = explicitName || (looksLikeName ? bare : undefined);
        if (email || named) {
          result.contact_details = {
            ...(named ? { name: clean(named) } : {}),
            ...(email ? { email: email.trim() } : {}),
          };
        }
      }
      break;
    }
    case "education": {
      if (!result.education?.length) {
        const cleaned = stripTerminal(text)
          .replace(/^(?:i am|i'm)\s+(?:currently\s+)?studying\s+/i, "")
          .replace(/^my education is\s+/i, "")
          .trim();
        const atMatch = cleaned.match(/^(.+?)\s+at\s+(.+)$/i);
        if (atMatch?.[1] && atMatch?.[2]) {
          result.education = [
            {
              qualification: clean(atMatch[1])!,
              institution: clean(atMatch[2])!,
              ...(/\bcurrently\b/i.test(text) || /\bstudying\b/i.test(text)
                ? { details: "currently studying" }
                : {}),
            },
          ];
        }
      }
      break;
    }
    case "skills": {
      if (!result.skills?.length) {
        const cleaned = stripTerminal(text)
          .replace(/^(?:my\s+)?skills\s+(?:are|include)\s+/i, "")
          .replace(/^i\s+(?:know|use)\s+/i, "")
          .trim();
        if (cleaned && cleaned.length <= 300 && !/[;]{2,}/.test(cleaned)) {
          const items = cleaned
            .split(/,\s*|\s+and\s+/i)
            .map((item) => item.trim())
            .filter((item) => item.length > 0 && item.length <= 60)
            .slice(0, 20);
          if (items.length) result.skills = items.map((name) => ({ name }));
        }
      }
      break;
    }
    case "experience": {
      if (!result.experience?.length) {
        const cleaned = stripTerminal(text)
          .replace(/^(?:i\s+(?:worked|work)\s+as|i\s+was|my\s+experience\s+is)\s+/i, "")
          .trim();
        const atMatch = cleaned.match(/^(.+?)\s+at\s+(.+)$/i);
        if (atMatch?.[1] && atMatch?.[2]) {
          result.experience = [
            {
              role: clean(atMatch[1]),
              organisation: clean(atMatch[2]),
            },
          ];
        }
      }
      break;
    }
    case "projects": {
      if (!result.projects?.length) {
        let cleaned = stripTerminal(text)
          .replace(/^(?:my\s+project\s+(?:is|was)|project\s*:?)\s*/i, "")
          .replace(/^(?:i\s+)?(?:built|developed|created|worked on)\s+(?:an|the|a)?\s*/i, "")
          .trim();
        const usingMatch = cleaned.match(/^(.+?)\s+using\s+(.+)$/i);
        if (usingMatch?.[1]) {
          const technologies = usingMatch[2]
            .split(/,\s*|\s+and\s+/i)
            .map((item) => item.trim())
            .filter(Boolean);
          cleaned = usingMatch[1].trim();
          result.projects = [
            {
              title: cleaned,
              ...(technologies.length ? { technologies } : {}),
            },
          ];
        } else if (cleaned && cleaned.length <= 160) {
          result.projects = [{ title: cleaned }];
        }
      }
      break;
    }
    case "achievements": {
      if (!result.achievements?.length) {
        const cleaned = stripTerminal(text)
          .replace(/^(?:my\s+)?(?:achievement|award|activity)\s+(?:is|was)\s+/i, "")
          .trim();
        if (cleaned && cleaned.length <= 220) {
          result.achievements = [{ title: cleaned }];
        }
      }
      break;
    }
    case "job_goal": {
      if (!result.job_goal?.primary_goal) {
        const cleaned = stripTerminal(text)
          .replace(/^(?:my\s+)?(?:career\s+)?goal\s+(?:is|would be)\s+/i, "")
          .replace(/^i\s+(?:want|would like)\s+to\s+(?:be|work as)\s+/i, "")
          .replace(/^(?:i am\s+)?(?:looking for|seeking|targeting)\s+(?:an?\s+)?/i, "")
          .replace(/\s+(?:role|position)$/i, "")
          .trim();
        if (cleaned && cleaned.length <= 140) {
          result.job_goal = { primary_goal: cleaned };
        }
      }
      break;
    }
  }

  result.confirmed_absence = Array.from(explicitAbsences);
  return result;
}

/**
 * Robust fallback fact extractor for offline evaluation or missing API keys.
 */
export function fallbackExtractFacts(rawText: string): ProposedProfileExtraction {
  // One character that is not a semicolon and does not end a sentence. Unlike [^.], this keeps
  // dotted technology names such as "Node.js" while never crossing into the next sentence/clause.
  const IN_CLAUSE = String.raw`(?:(?![.!?](?:\s|$))[^;])`;
  const CLAUSE_END = String.raw`(?=;|[.!?](?:\s|$)|$)`;
  const absences = detectConfirmedAbsences(rawText);
  const extraction: ProposedProfileExtraction = {
    confirmed_absence: absences,
  };

  const clean = (value?: string) => value?.trim().replace(/\s+/g, " ");
  const splitList = (value: string) =>
    value
      .split(/,\s*|\s+and\s+/i)
      .map((item) => item.trim())
      .filter(Boolean);

  // Contact details. Preserve only text explicitly present in the same user turn.
  const emailMatch = rawText.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  const nameMatch = rawText.match(/\bmy name is\s+(.+?)(?=\s+and\s+my\s+email\s+is|[.!]|$)/i);
  const phoneMatch = rawText.match(/(?:phone|mobile)(?:\s+number)?\s*(?:is|:)?\s*(\+?[0-9][0-9\s-]{7,19})/i);
  if (emailMatch || nameMatch || phoneMatch) {
    extraction.contact_details = {
      name: clean(nameMatch?.[1]),
      email: clean(emailMatch?.[1]),
      phone: clean(phoneMatch?.[1]),
    };
  }

  // Evaluation/intake-style education sentence, e.g.
  // Common current-study wording. Preserve the fact that the degree is in progress so
  // downstream CV wording never implies completion/graduation.
  const educationWithStageMatch = rawText.match(
    /\bi am\s+(.+?)\s+studying\s+(.+?)\s+at\s+(.+?)(?=\.(?:\s|$))/i
  );
  const simpleCurrentStudyMatch = rawText.match(
    /\bi am\s+(currently\s+)?studying\s+(.+?)\s+at\s+(.+?)(?=\.(?:\s|$))/i
  );
  const graduatingMatch = rawText.match(
    /\bi am\s+graduating\s+with\s+(.+?)\s+from\s+(.+?)(?=\.(?:\s|$))/i
  );
  const graduatedMatch = rawText.match(
    /\bi (?:have\s+)?graduated\s+(?:with|from)\s+(.+?)\s+(?:from|at)\s+(.+?)(?=\.(?:\s|$))/i
  );
  if (educationWithStageMatch) {
    extraction.education = [{
      qualification: clean(educationWithStageMatch[2])!,
      institution: clean(educationWithStageMatch[3])!,
      details: `${clean(educationWithStageMatch[1]) || ""} studying`.trim(),
    }];
  } else if (simpleCurrentStudyMatch) {
    extraction.education = [{
      qualification: clean(simpleCurrentStudyMatch[2])!,
      institution: clean(simpleCurrentStudyMatch[3])!,
      details: simpleCurrentStudyMatch[1] ? "currently studying" : "studying",
    }];
  } else if (graduatingMatch) {
    extraction.education = [{
      qualification: clean(graduatingMatch[1])!,
      institution: clean(graduatingMatch[2])!,
      details: "graduating",
    }];
  } else if (graduatedMatch) {
    extraction.education = [{
      qualification: clean(graduatedMatch[1])!,
      institution: clean(graduatedMatch[2])!,
      details: "graduated",
    }];
  }

  // Explicit skill-list wording. Restrict deterministic skill recovery to text the user
  // explicitly framed as skills/knowledge rather than scanning every technology mentioned
  // elsewhere in the introduction. This prevents project requirements or negated technology
  // statements from silently becoming candidate skills.
  const skillListMatch = rawText.match(
    /\bmy (?:confirmed )?skills (?:are|include)\s+(.+?)(?=\.(?:\s|$))/i
  );
  const knowSkillsMatch = rawText.match(
    /\bi know\s+(.+?)(?=\s+and\s+(?:(?:i\s+)?(?:study|am\s+studying)|i['’]m\s+studying)\b|\.(?:\s|$))/i
  );
  const foundSkills = new Map<string, { name: string }>();
  const declaredSkillsText = skillListMatch?.[1] || knowSkillsMatch?.[1];
  if (declaredSkillsText) {
    for (const rawItem of splitList(declaredSkillsText)) {
      const item = rawItem.replace(/^(?:and\s+)/i, "").replace(/[.;]+$/g, "").trim();
      if (item && item.length <= 80) foundSkills.set(item.toLowerCase(), { name: item });
    }
  }
  if (foundSkills.size > 0) extraction.skills = Array.from(foundSkills.values());

  // Experience sentences emitted by introFromReference(). Multiple entries are supported.
  const experiences: NonNullable<ProposedProfileExtraction["experience"]> = [];
  const expRe = /\bmy experience includes\s+(.+?)\s+at\s+(.+?)\.\s*([\s\S]*?)(?=\s+My experience includes\b|\s+I have no professional work experience\b|\s+I completed the project\b|\s+An achievement or activity\b|\s+I have no achievements\b|\s+I am looking for\b|$)/gi;
  let expMatch: RegExpExecArray | null;
  while ((expMatch = expRe.exec(rawText)) !== null) {
    const role = clean(expMatch[1]);
    const organisation = clean(expMatch[2]);
    const description = clean(expMatch[3])?.replace(/\.$/, "");
    experiences.push({
      role,
      organisation,
      ...(description ? { description } : {}),
    });
  }

  // Common natural-language internship/work wording used by the UI sample and real users.
  // Every captured field must be literally present in the same sentence.
  const internshipMatch = rawText.match(
    /\bi completed\s+(?:an?\s+)?(.+?)\s+internship\s+as\s+(?:an?\s+)?(.+?)\s+at\s+(.+?)(?:,\s*where\s+(.+?))?(?=\.(?:\s|$))/i
  );
  if (internshipMatch) {
    const dates = clean(internshipMatch[1]);
    const role = clean(internshipMatch[2]);
    const organisation = clean(internshipMatch[3]);
    const description = clean(internshipMatch[4])?.replace(/^i\s+/i, "");
    experiences.push({
      role,
      organisation,
      type: "internship",
      ...(dates ? { dates } : {}),
      ...(description ? { description } : {}),
    });
  }

  const workedAtMatch = rawText.match(
    /\bi (?:worked|work)(?:\s+(?:part[- ]time|full[- ]time))?\s+as\s+(?:an?\s+)?(.+?)\s+at\s+(.+?)(?:,\s*where\s+(.+?))?(?=\.(?:\s|$))/i
  );
  if (workedAtMatch) {
    experiences.push({
      role: clean(workedAtMatch[1]),
      organisation: clean(workedAtMatch[2]),
      ...(workedAtMatch[3] ? { description: clean(workedAtMatch[3])?.replace(/^i\s+/i, "") } : {}),
    });
  }

  if (experiences.length > 0) {
    const deduped = new Map<string, NonNullable<ProposedProfileExtraction["experience"]>[number]>();
    for (const item of experiences) {
      const key = `${String(item.role || "").toLowerCase()}|${String(item.organisation || "").toLowerCase()}`;
      const existing = deduped.get(key);
      deduped.set(key, existing ? { ...existing, ...item } : item);
    }
    extraction.experience = Array.from(deduped.values());
  }

  // Project sentences emitted by introFromReference(). Multiple projects are supported.
  const projects: NonNullable<ProposedProfileExtraction["projects"]> = [];
  const projectRe = /\bi completed the project\s+(.+?)\.\s*([\s\S]*?)\s+Technologies I used were\s+(.+?)\.(?=\s+I completed the project\b|\s+An achievement or activity\b|\s+I have no achievements\b|\s+I am looking for\b|$)/gi;
  let projectMatch: RegExpExecArray | null;
  while ((projectMatch = projectRe.exec(rawText)) !== null) {
    const title = clean(projectMatch[1]);
    const description = clean(projectMatch[2])?.replace(/\.$/, "");
    const technologies = splitList(projectMatch[3]);
    if (title) {
      projects.push({
        title,
        ...(description ? { description } : {}),
        ...(technologies.length ? { technologies } : {}),
      });
    }
  }

  // Common interactive wording: "built an X using A and B as my final year project".
  // Parse the clean project title, technologies, and context separately so the title is not
  // polluted with "using ..." / "as my final year project" wording.
  if (projects.length === 0) {
    const contextualProjectMatch = rawText.match(
      /(?:^|[.!?]\s+)(?:i\s+)?(?:built|developed|created|worked on)\s+(?:an|a)?\s*([^.!?]+?)\s+using\s+([^.!?]+?)\s+as\s+(?:my\s+)?((?:final[- ]year|capstone|coursework)\s+project)(?=[.!?]|$)/i
    );
    if (contextualProjectMatch) {
      const title = clean(contextualProjectMatch[1]);
      const techStr = clean(contextualProjectMatch[2]);
      const context = clean(contextualProjectMatch[3]);
      const technologies = techStr ? splitList(techStr) : undefined;
      if (title) {
        projects.push({
          title: title.charAt(0).toUpperCase() + title.slice(1),
          context,
          description: `Built ${title}${techStr ? ` using ${techStr}` : ""}.`,
          technologies,
        });
      }
    }
  }

  // More general project wording used during interactive turns and complete introductions.
  // Parse every explicitly stated project-like sentence rather than only the first one.
  // This is intentionally conservative and only recognises statements where the user says
  // they completed/built/developed/created/worked on something.
  const addProject = (item: NonNullable<ProposedProfileExtraction["projects"]>[number]) => {
    const title = clean(item.title);
    if (!title) return;
    const key = title
      .toLowerCase()
      .replace(/^\s*(?:an|the|a)\s+/i, "")
      .replace(/\s+using\s+.+$/i, "")
      .replace(/\s+project$/i, "")
      .replace(/[^a-z0-9+#-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!key) return;

    const duplicate = projects.find((project) => {
      const existing = clean(project.title) || "";
      const existingKey = existing
        .toLowerCase()
        .replace(/^\s*(?:an|the|a)\s+/i, "")
        .replace(/\s+using\s+.+$/i, "")
        .replace(/\s+project$/i, "")
        .replace(/[^a-z0-9+#-]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      return existingKey === key;
    });
    if (duplicate) return;
    projects.push({ ...item, title });
  };

  // Example: "I completed an image classification project using Python and PyTorch
  // where I trained and compared image classification models."
  const completedProjectRe = new RegExp(String.raw`\bi completed\s+(?:an?\s+)?(${IN_CLAUSE}+?\bproject)\s+using\s+(${IN_CLAUSE}+?)(?:\s+where\s+(${IN_CLAUSE}+?))?${CLAUSE_END}`, "gi");
  let completedProjectMatch: RegExpExecArray | null;
  while ((completedProjectMatch = completedProjectRe.exec(rawText)) !== null) {
    const title = clean(completedProjectMatch[1]);
    const techStr = clean(completedProjectMatch[2]);
    const detail = clean(completedProjectMatch[3]);
    const technologies = techStr ? splitList(techStr) : undefined;
    if (title) {
      addProject({
        title: title.charAt(0).toUpperCase() + title.slice(1),
        description: detail
          ? `${detail.charAt(0).toUpperCase() + detail.slice(1)}.`
          : `Completed ${title}${techStr ? ` using ${techStr}` : ""}.`,
        technologies,
      });
    }
  }

  // Example: "I also built a small REST API using Python."
  // Treat common software artefacts as projects even when the user does not literally use
  // the word "project". This does not match Sarah's "built microservices with Node.js"
  // experience clause because that uses "with" and does not name one of these artefacts.
  const softwareArtifactRe = new RegExp(String.raw`\bi\s+(?:also\s+)?(?:built|developed|created)\s+(?:an?\s+)?(${IN_CLAUSE}+?(?:api|website|web app|application|app|dashboard|assistant|tool|system|model|classifier|pipeline|prototype|study))(?:\s+for\s+(${IN_CLAUSE}+?))?\s+using\s+(${IN_CLAUSE}+?)${CLAUSE_END}`, "gi");
  let softwareArtifactMatch: RegExpExecArray | null;
  while ((softwareArtifactMatch = softwareArtifactRe.exec(rawText)) !== null) {
    const title = clean(softwareArtifactMatch[1]);
    const context = clean(softwareArtifactMatch[2]);
    const techStr = clean(softwareArtifactMatch[3]);
    const technologies = techStr ? splitList(techStr) : undefined;
    if (title) {
      addProject({
        title: title.charAt(0).toUpperCase() + title.slice(1),
        ...(context ? { context } : {}),
        description: `Built ${title}${context ? ` for ${context}` : ""}${techStr ? ` using ${techStr}` : ""}.`,
        technologies,
      });
    }
  }

  // Common coursework wording where the user says they "completed" a named study, prototype,
  // assistant or other artefact without literally using the word "project".
  // Example: "I also completed a Text Classification Study using Python ... where I compared ..."
  const completedArtifactRe = new RegExp(String.raw`\bi\s+(?:also\s+)?completed\s+(?:an?\s+)?(${IN_CLAUSE}+?(?:study|prototype|assistant|tool|system|model|classifier|pipeline|dashboard|api|application|app))\s+using\s+(${IN_CLAUSE}+?)(?:,?\s+where\s+(${IN_CLAUSE}+?))?${CLAUSE_END}`, "gi");
  let completedArtifactMatch: RegExpExecArray | null;
  while ((completedArtifactMatch = completedArtifactRe.exec(rawText)) !== null) {
    const title = clean(completedArtifactMatch[1]);
    const techStr = clean(completedArtifactMatch[2]);
    const detail = clean(completedArtifactMatch[3]);
    const technologies = techStr ? splitList(techStr) : undefined;
    if (title) {
      addProject({
        title: title.charAt(0).toUpperCase() + title.slice(1),
        description: detail
          ? `${detail.charAt(0).toUpperCase() + detail.slice(1)}.`
          : `Completed ${title}${techStr ? ` using ${techStr}` : ""}.`,
        technologies,
      });
    }
  }

  // Existing generic form: "built/developed ... project [using ...]".
  const generalProjectRe = /(?:built|developed|created|worked on)\s+(?:an|a)?\s*([a-z0-9\s_-]+?project)(?:\s+using\s+(.+?))?(?=\.(?:\s|$)|[!?](?:\s|$)|$)/gi;
  let generalProjectMatch: RegExpExecArray | null;
  while ((generalProjectMatch = generalProjectRe.exec(rawText)) !== null) {
    const title = clean(generalProjectMatch[1]);
    const techStr = clean(generalProjectMatch[2]);
    const technologies = techStr ? splitList(techStr) : undefined;
    if (title) {
      addProject({
        title: title.charAt(0).toUpperCase() + title.slice(1),
        description: `Built ${title}${techStr ? ` using ${techStr}` : ""}.`,
        technologies,
      });
    }
  }

  if (projects.length > 0) extraction.projects = projects;

  // Explicit achievement/activity list used by the evaluation intake.
  const achievementMatch = rawText.match(
    /\ban achievement or activity i want to include is:?\s*([\s\S]*?)(?=\.(?:\s+I am looking for\b|$))/i
  );
  const activityMatch = rawText.match(
    /\ban activity i want to include is\s+([\s\S]*?)(?=;\s*this activity\b|\.(?:\s+I am looking for\b|$))/i
  );
  const achievementText = achievementMatch?.[1] || activityMatch?.[1];
  if (achievementText) {
    const achievements = achievementText
      .split(/;\s*/)
      .map((title) => clean(title))
      .filter((title): title is string => Boolean(title))
      .map((title) => ({ title }));
    if (achievements.length > 0) extraction.achievements = achievements;
  } else {
    const awardedMatch = rawText.match(
      /\bi (?:was\s+awarded|received|won)\s+(.+?)(?=\.(?:\s|$))/i
    );
    if (awardedMatch?.[1]) {
      extraction.achievements = [{ title: clean(awardedMatch[1])! }];
    }
  }

  // Job goal detection. Preserve the explicitly named target role and, when supplied,
  // the stated focus as a supporting preference.
  const goalWithPositionMatch = rawText.match(
    /\bi am looking for\s+(?:an?\s+)?(.+?)\s+(?:role|position)(?:\s+focusing on\s+(.+?))?(?=[.!]|$)/i
  );
  const explicitGoalMatch = rawText.match(/\bi am looking for\s+(?:an?\s+)?(.+?)\s+role(?=[.!]|$)/i);
  const generalGoalMatch = rawText.match(
    /(?:looking for|seeking|targeting|goal is|aiming for|want to find)\s+(?:an?\s+)?([a-z0-9\s/–-]+?(?:intern|engineer|developer|specialist|analyst|position|role))/i
  );
  const goal = clean(goalWithPositionMatch?.[1] || explicitGoalMatch?.[1] || generalGoalMatch?.[1]);
  const focus = clean(goalWithPositionMatch?.[2]);
  if (goal) extraction.job_goal = {
    primary_goal: goal.replace(/\s+(?:role|position)$/i, "").trim(),
    ...(focus ? { supporting_preferences: [focus] } : {}),
  };

  return extraction;
}

function mergeEvidenceOnlyExtraction(
  modelData: ProposedProfileExtraction,
  literalData: ProposedProfileExtraction
): ProposedProfileExtraction {
  const result: ProposedProfileExtraction = { ...modelData };

  if (literalData.contact_details || modelData.contact_details) {
    result.contact_details = {
      ...(literalData.contact_details || {}),
      ...(modelData.contact_details || {}),
    };
    // Observed in a live run: the model copied the email address into "phone". A phone value
    // must look like a phone number; otherwise it is dropped (the candidate can add it in review).
    const phone = result.contact_details.phone;
    if (typeof phone === "string" && (phone.includes("@") || (phone.match(/\d/g) || []).length < 6)) {
      delete result.contact_details.phone;
    }
  }

  const mergeByKey = <T extends Record<string, any>>(
    modelItems: T[] | undefined,
    literalItems: T[] | undefined,
    keyFn: (item: T) => string
  ): T[] | undefined => {
    const map = new Map<string, T>();
    for (const item of literalItems || []) map.set(keyFn(item), { ...item });
    for (const item of modelItems || []) {
      const key = keyFn(item);
      map.set(key, { ...(map.get(key) || {}), ...item });
    }
    return map.size ? Array.from(map.values()) : undefined;
  };

  const canonicalEducationPart = (value: unknown) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/^[\s]*(?:an|the|a)\s+/i, "")
      .replace(/[.,;:]+$/g, "")
      .replace(/\s+/g, " ");

  result.education = mergeByKey(
    modelData.education,
    literalData.education,
    (item) => `${canonicalEducationPart(item.qualification)}|${canonicalEducationPart(item.institution)}`
  );
  result.experience = mergeByKey(
    modelData.experience,
    literalData.experience,
    (item) => {
      const role = String(item.role || "").trim().toLowerCase();
      const organisation = String(item.organisation || "").trim().toLowerCase();
      if (role || organisation) return `${role}|${organisation}`;
      return `${String(item.type || "").trim().toLowerCase()}|${String(item.dates || "").trim().toLowerCase()}|${String(item.description || "").trim().toLowerCase()}`;
    }
  );
  const cleanProjectTitle = (value: unknown) => {
    let text = String(value || "").trim();
    // Gemini can occasionally absorb the end of the preceding experience sentence into a
    // project title, e.g. "Microservices with Node.js. I developed an open-source task
    // management tool". Keep the project clause after the final explicit project-building verb.
    const embeddedVerb = text.match(/(?:^|[.!?]\s+)(?:i\s+)?(?:built|developed|created|worked on)\s+(?:an|the|a)?\s*(.+)$/i);
    if (embeddedVerb?.[1]) text = embeddedVerb[1].trim();
    text = text
      .replace(/^(?:i\s+)?(?:built|developed|created|worked on)\s+(?:an|the|a)?\s*/i, "")
      .replace(/\s+using\s+.+$/i, "")
      .replace(/\s+(?:as|for)\s+(?:my\s+)?(?:final[- ]year|capstone|coursework)\s+project.*$/i, "")
      .trim();
    return text;
  };

  const canonicalProjectTitle = (value: unknown) =>
    cleanProjectTitle(value)
      .toLowerCase()
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/^\s*(?:an|the|a)\s+/i, "")
      .replace(/\s+(?:final[- ]year|capstone|coursework)\s+project$/i, "")
      .replace(/\s+project$/i, "")
      .replace(/[^a-z0-9+#-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const cleanProjectDescription = (value: unknown, title: unknown) => {
    const text = String(value || "").trim();
    if (!text) return undefined;
    const keyTokens = canonicalProjectTitle(title)
      .split(" ")
      .filter((token) => token.length > 2 && !["the", "and", "with", "using", "project"].includes(token));
    const sentences = text.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
    if (sentences.length <= 1 || keyTokens.length === 0) return text;
    const scored = sentences
      .map((sentence) => {
        const lower = sentence.toLowerCase();
        const score = keyTokens.reduce((count, token) => count + (lower.includes(token) ? 1 : 0), 0);
        return { sentence, score };
      })
      .sort((a, b) => b.score - a.score);
    // If one sentence clearly describes the project, discard unrelated leading experience text.
    if (scored[0] && scored[0].score >= Math.min(2, keyTokens.length)) return scored[0].sentence;
    return text;
  };

  const mergeProjects = (
    modelItems: NonNullable<ProposedProfileExtraction["projects"]> | undefined,
    literalItems: NonNullable<ProposedProfileExtraction["projects"]> | undefined
  ) => {
    const map = new Map<string, NonNullable<ProposedProfileExtraction["projects"]>[number]>();
    const add = (item: NonNullable<ProposedProfileExtraction["projects"]>[number]) => {
      const cleanedTitle = cleanProjectTitle(item.title);
      const key = canonicalProjectTitle(cleanedTitle);
      if (!key) return;
      const cleanedDescription = cleanProjectDescription(item.description, cleanedTitle);
      const normalizedItem = {
        ...item,
        title: cleanedTitle || String(item.title || "").trim(),
        description: cleanedDescription,
        technologies: item.technologies ? [...item.technologies] : undefined,
      };
      const existing = map.get(key);
      if (!existing) {
        map.set(key, normalizedItem);
        return;
      }

      // Prefer the cleaner/shorter title when two extraction paths describe the same project.
      const existingTitle = String(existing.title || "").trim();
      const incomingTitle = String(normalizedItem.title || "").trim();
      const title =
        incomingTitle && (!existingTitle || incomingTitle.length < existingTitle.length)
          ? incomingTitle
          : existingTitle;

      const technologies = Array.from(
        new Map(
          [...(existing.technologies || []), ...(normalizedItem.technologies || [])]
            .filter(Boolean)
            .map((technology) => [technology.toLowerCase(), technology])
        ).values()
      );

      const descriptions = [existing.description, normalizedItem.description]
        .filter((value): value is string => Boolean(value && value.trim()))
        .sort((a, b) => a.length - b.length);

      map.set(key, {
        ...existing,
        ...normalizedItem,
        title,
        context: existing.context || normalizedItem.context,
        // Prefer the concise project-specific description after cleanup. The longer model text
        // may include a preceding experience sentence and must not leak across sections.
        description: descriptions[0],
        technologies: technologies.length ? technologies : undefined,
      });
    };

    for (const item of literalItems || []) add(item);
    for (const item of modelItems || []) add(item);
    return map.size ? Array.from(map.values()) : undefined;
  };

  result.projects = mergeProjects(modelData.projects, literalData.projects);
  result.achievements = mergeByKey(
    modelData.achievements,
    literalData.achievements,
    (item) => String(item.title || "").toLowerCase()
  );

  const skills = new Map<string, { name: string }>();
  for (const skill of literalData.skills || []) {
    const name = skill.name.trim();
    if (name) skills.set(name.toLowerCase(), { name });
  }
  for (const skill of modelData.skills || []) {
    const name = skill.name.trim();
    if (name) skills.set(name.toLowerCase(), { name });
  }
  if (skills.size) result.skills = Array.from(skills.values());

  if (literalData.job_goal || modelData.job_goal) {
    result.job_goal = {
      ...(literalData.job_goal || {}),
      ...(modelData.job_goal || {}),
    };
  }

  result.confirmed_absence = Array.from(
    new Set([...(literalData.confirmed_absence || []), ...(modelData.confirmed_absence || [])])
  ) as any;

  return result;
}

/**
 * Structured output responseSchema definition for Gemini.
 */
export const GEMINI_EXTRACTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    contact_details: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        email: { type: Type.STRING },
        phone: { type: Type.STRING },
        location: { type: Type.STRING },
        links: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
    },
    education: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          qualification: { type: Type.STRING },
          institution: { type: Type.STRING },
          location: { type: Type.STRING },
          dates: { type: Type.STRING },
          details: { type: Type.STRING },
        },
        required: ["qualification", "institution"],
      },
    },
    skills: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
        },
        required: ["name"],
      },
    },
    experience: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          role: { type: Type.STRING },
          organisation: { type: Type.STRING },
          type: { type: Type.STRING },
          dates: { type: Type.STRING },
          description: { type: Type.STRING },
        },
      },
    },
    projects: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          context: { type: Type.STRING },
          description: { type: Type.STRING },
          technologies: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ["title"],
      },
    },
    achievements: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          context: { type: Type.STRING },
        },
        required: ["title"],
      },
    },
    job_goal: {
      type: Type.OBJECT,
      properties: {
        primary_goal: { type: Type.STRING },
        supporting_preferences: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
    },
    confirmed_absence: {
      type: Type.ARRAY,
      items: {
        type: Type.STRING,
      },
    },
  },
};

export interface ExtractionClientInterface {
  models: {
    generateContent: (args: any) => Promise<{ text?: string }>;
  };
}

/**
 * Extracts proposed profile facts from a raw user introduction text using Gemini.
 * Validates the raw response against the strict Zod ProposedProfileExtractionSchema.
 * Allows dependency injection of a mock model client for deterministic testing.
 */
export async function extractProfileFacts(
  rawIntroduction: string,
  options?: {
    client?: ExtractionClientInterface;
    model?: string;
  }
): Promise<ProposedProfileExtraction> {
  if (!rawIntroduction || rawIntroduction.trim().length === 0) {
    throw new Error("Introduction text must not be empty.");
  }

  const detectedAbsences = detectConfirmedAbsences(rawIntroduction);
  const config = getServerConfig();
  const apiKey = config.GEMINI_API_KEY;

  // If no mock client and no real API key, use deterministic fallback
  if (!options?.client && (!apiKey || apiKey === "YOUR_GEMINI_API_KEY")) {
    const fallback = fallbackExtractFacts(rawIntroduction);
    return fallback;
  }

  try {
    const client = options?.client ?? getGeminiClient();
    const modelName = options?.model ?? config.GEMINI_GENERATION_MODEL;

    const response: any = await withTimeout(
      client.models.generateContent({
        model: modelName,
        contents: rawIntroduction,
        config: {
          systemInstruction: PROFILE_EXTRACTION_SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: GEMINI_EXTRACTION_RESPONSE_SCHEMA,
        },
      }),
      12000,
      "Profile extraction"
    );

    const responseText = response.text;
    if (!responseText || responseText.trim().length === 0) {
      const fallback = fallbackExtractFacts(rawIntroduction);
      return fallback;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(responseText.trim());
    } catch (err) {
      if (options?.client) {
        throw new Error(
          `Failed to parse Gemini extraction response as JSON: ${(err as Error).message}`
        );
      }
      const fallback = fallbackExtractFacts(rawIntroduction);
      return fallback;
    }

    const validationResult = ProposedProfileExtractionSchema.safeParse(parsedJson);
    if (!validationResult.success) {
      if (options?.client) {
        const errorIssues = validationResult.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; ");
        throw new Error(
          `Model extraction output failed schema validation: ${errorIssues}`
        );
      }
      const fallback = fallbackExtractFacts(rawIntroduction);
      return fallback;
    }

    const data = validationResult.data;
    // Reconcile the model result with a deterministic parser that is restricted to literal text
    // from the same user turn. This makes the intake robust to conservative model omissions while
    // preserving the evidence boundary: no external/profile-reference facts are added here.
    const deterministicExplicit = fallbackExtractFacts(rawIntroduction);
    deterministicExplicit.confirmed_absence = Array.from(
      new Set([...(deterministicExplicit.confirmed_absence || []), ...detectedAbsences])
    ) as any;
    return mergeEvidenceOnlyExtraction(data, deterministicExplicit);
  } catch (err) {
    // If client was explicitly passed (e.g. testing schema failure), rethrow if requested, or fallback
    if (options?.client) {
      throw err;
    }
    const fallback = fallbackExtractFacts(rawIntroduction);
    return fallback;
  }
}

/**
 * Orchestrates the full introduction extraction workflow:
 * 1. Resolves or creates user profile session.
 * 2. Saves raw introduction as a UserTurn (type: 'introduction') BEFORE calling Gemini.
 * 3. Calls extractProfileFacts.
 * 4. Applies validated facts to ProfileDraft using the introduction turn as provenance.
 * 5. Returns updated draft, completeness report, extraction facts, and user turn.
 */
export async function processIntroductionExtraction(
  rawIntroduction: string,
  userId?: string,
  options?: {
    client?: ExtractionClientInterface;
    model?: string;
  }
): Promise<{
  userId: string;
  turn: UserTurn;
  draft: ProfileDraft;
  extraction: ProposedProfileExtraction;
  report: ProfileCompletenessReport;
}> {
  let targetUserId: string;
  if (userId !== undefined && userId !== null && userId.trim().length > 0) {
    const existing = getUserSession(userId);
    if (!existing) {
      throw new Error(`User session not found for userId: "${userId}"`);
    }
    targetUserId = userId;
  } else {
    const newSession = createUserSession();
    targetUserId = newSession.user_id;
  }

  // Preserve raw introduction as UserTurn FIRST
  const turn = addUserTurn(targetUserId, "introduction", rawIntroduction);

  // Extract facts via Gemini
  const extraction = await extractProfileFacts(rawIntroduction, options);

  // Apply extracted facts to ProfileDraft using turn_id as provenance
  const draft = applyExtractedFacts(targetUserId, turn.turn_id, extraction);

  // Calculate completeness
  const report = calculateProfileCompleteness(draft);

  return {
    userId: targetUserId,
    turn,
    draft,
    extraction,
    report,
  };
}
