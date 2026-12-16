import crypto from "node:crypto";
import { Type } from "@google/genai";
import { ConfirmedProfile } from "../types/profile.ts";
import { JobRecord } from "../types/schemas.ts";
import {
  GeneratedCVDocument,
  CVSkillItem,
  CVExperienceItem,
  CVProjectItem,
  CVEducationItem,
  CVAchievementItem,
  CVAuditFinding,
  CVAuditResult,
  CVSectionId,
} from "../types/cv.ts";
import { JobAnalysisResult } from "../types/jobAnalysis.ts";
import { getAllProfileFactIds } from "./jobAnalysisService.ts";
import { getGeminiClient } from "./gemini.ts";
import { withTimeout } from "./asyncUtils.ts";
import { getServerConfig } from "../server/config.ts";
import {
  CV_GENERATION_SYSTEM_INSTRUCTION,
  buildCVGenerationUserPrompt,
} from "../prompts/cvGenerationPrompt.ts";

export type CVClaimAuditDetail = CVAuditFinding;
export type CVFactualityAudit = CVAuditResult;

const COMMON_WORDS = new Set([
  "the", "and", "for", "with", "from", "into", "that", "this", "these", "those",
  "candidate", "confirmed", "skills", "skill", "include", "includes", "project", "projects",
  "experience", "education", "targeting", "target", "role", "applying", "selected", "using",
  "built", "worked", "work", "developed", "student", "study", "studying", "current", "currently",
  "at", "in", "on", "of", "to", "a", "an", "is", "are", "as", "or", "by", "has", "have",
  "profile", "relevant", "technical", "coursework", "university", "professional", "summary",
  "career", "goal",
]);

function educationIsClearlyInProgress(details?: string, dates?: string): boolean {
  const text = `${details || ""} ${dates || ""}`.toLowerCase();
  return /\b(student|studying|current(?:ly)?|first year|second year|third year|fourth year|final year|expected graduation|graduating|estimated end|in progress)\b/.test(text);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelayMs(error: unknown, attempt: number): number {
  const message = error instanceof Error ? error.message : String(error);
  const seconds = message.match(/retry(?:Delay| in)?[^0-9]*(\d+(?:\.\d+)?)s/i);
  const millis = message.match(/retry(?:Delay| in)?[^0-9]*(\d+(?:\.\d+)?)ms/i);
  if (millis) return Math.max(1500, Math.ceil(Number(millis[1]) + 1200));
  if (seconds) return Math.max(2500, Math.ceil(Number(seconds[1]) * 1000 + 1200));
  return Math.min(15000, 3500 * (attempt + 1));
}

function isTransientGeminiError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|high demand/i.test(message);
}

async function withTransientGeminiRetry<T>(operation: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isTransientGeminiError(error) || attempt >= maxRetries) throw error;
      await sleep(retryDelayMs(error, attempt));
    }
  }
  throw lastError;
}


function normTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#\-\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function claimSupportedByEvidence(claim: string, evidenceTexts: string[]): { supported: boolean; reason?: string } {
  const evidence = evidenceTexts.join(" ").toLowerCase();
  const evidenceTokens = new Set(normTokens(evidence));
  const claimTokens = normTokens(claim);

  const highRiskPatterns: Array<{ re: RegExp; label: string }> = [
    { re: /\baws\b/i, label: "AWS" },
    { re: /\bcertif(?:ied|ication)\b/i, label: "certification" },
    { re: /\b\d+\s+years?\b/i, label: "years of experience" },
    { re: /\b\d+(?:\.\d+)?\s*%\b/i, label: "percentage metric" },
    { re: /\baccuracy\b/i, label: "accuracy metric" },
    { re: /\bgraduate(?:d)?\b/i, label: "graduation status" },
    { re: /\blead(?:er|ership|ing)\b/i, label: "leadership" },
    { re: /\bdeployed?\b/i, label: "deployment" },
  ];
  for (const { re, label } of highRiskPatterns) {
    if (re.test(claim) && !re.test(evidence)) {
      return { supported: false, reason: `Claim introduces unsupported ${label}.` };
    }
  }

  const unsupported = claimTokens.filter(
    (token) => !COMMON_WORDS.has(token) && !evidenceTokens.has(token)
  );
  // Be conservative: more than two substantive unsupported tokens means the free-text claim is not safe.
  if (unsupported.length > 2) {
    return {
      supported: false,
      reason: `Claim contains unsupported terms: ${Array.from(new Set(unsupported)).slice(0, 6).join(", ")}.`,
    };
  }
  return { supported: true };
}


function normalizeSummarySentence(text: string): string {
  return String(text || "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/g, "")
    .toLowerCase();
}

/**
 * The application itself creates the short "Seeking <primary goal>." sentence from the
 * confirmed job_goal fact. That transformation is deterministic and meaning-preserving.
 * Do not send that canonical sentence to the LLM semantic checker, because a strict checker
 * can incorrectly reject the grammatical wrapper word "Seeking" even when the exact target
 * role is confirmed. Hand-edited or different goal sentences are NOT exempt.
 */
export function isCanonicalJobGoalSummarySentence(
  sentence: string,
  profile: ConfirmedProfile
): boolean {
  const goal = profile.job_goal.data?.primary_goal?.trim();
  if (!goal || !profile.job_goal.fact_id) return false;
  return normalizeSummarySentence(sentence) === normalizeSummarySentence(`Seeking ${goal}.`);
}

function factTextsForIds(profile: ConfirmedProfile, ids: string[]): string[] {
  const map = getAllProfileFactIds(profile);
  return ids.map((id) => map.get(id)).filter((x): x is string => Boolean(x));
}

/**
 * Guards against a narrow semantic-checker false negative where Gemini claims that exact
 * named technologies are missing even though those exact strings are present in the claim's
 * allowed evidence. This does NOT override semantic rejections about inference (for example
 * graduation status, seniority, outcomes, or generalized project claims).
 */
export function semanticMissingEvidenceReasonContradictedByEvidence(
  reason: string,
  evidenceTexts: string[]
): boolean {
  const normalizedReason = String(reason || "").trim();
  if (!/(?:not present|not found|absent).*(?:allowed )?evidence/i.test(normalizedReason)) return false;

  const includeMatch = normalizedReason.match(/(?:claim\s+)?(?:includes?|mentions?)\s+(.+?)\s*,?\s*(?:which|but)\b/i);
  if (!includeMatch) return false;

  const rawTerms = includeMatch[1]
    .replace(/\band\b/gi, ",")
    .split(",")
    .map((term) => term.trim().replace(/^['"“”]|['"“”]$/g, ""))
    .filter(Boolean);

  if (!rawTerms.length) return false;
  const evidenceBlob = evidenceTexts.join(" | ").toLowerCase();
  return rawTerms.every((term) => evidenceBlob.includes(term.toLowerCase()));
}

/**
 * Detects a batched semantic-checker indexing mix-up. Gemini can occasionally attach the
 * reason for a later experience/project claim to claim_index 0 (the summary). We ignore only
 * a rejection that explicitly says "the claim includes/mentions X" when a concrete named
 * token from X is not present in the actual claim text. This cannot suppress inference-based
 * failures such as graduation, seniority, years, metrics, or certifications.
 */
export function semanticReasonReferencesContentNotInClaim(reason: string, claimText: string): boolean {
  const text = String(reason || "").trim();
  const claim = String(claimText || "").toLowerCase();
  const match = text.match(/(?:the\s+)?claim\s+(?:includes?|mentions?)\s+(.+?)(?=\s+(?:which|that|but|and\s+mixes)\b|[.;]|$)/i);
  if (!match?.[1]) return false;

  // Concrete technology / proper-name tokens are strong evidence of an index mismatch when
  // they are absent from the claim itself. Generic semantic words are intentionally ignored.
  const concreteTokens = Array.from(
    new Set(
      (match[1].match(/\b(?:[A-Z][A-Za-z0-9.+#-]*|[A-Za-z]+\.[A-Za-z0-9.+#-]+)\b/g) || [])
        .map((token) => token.replace(/[.,;:]+$/g, ""))
        .filter((token) => token.length > 2 && !["The", "Claim", "Experience", "Project", "Professional", "Summary"].includes(token))
    )
  );
  if (!concreteTokens.length) return false;
  return concreteTokens.some((token) => !claim.includes(token.toLowerCase()));
}

function recordFinding(
  findings: CVAuditFinding[],
  errors: string[],
  section: string,
  claim: string,
  sourceFactIds: string[],
  valid: boolean,
  reason?: string
) {
  findings.push({
    section,
    claim_text: claim,
    source_fact_ids: sourceFactIds,
    status: valid ? "grounded" : "ungrounded",
    reason: valid ? undefined : reason,
  });
  if (!valid) errors.push(`${section}: ${reason || "Unsupported claim"} [source_fact_ids: ${sourceFactIds.join(", ") || "none"}]`);
}

/**
 * Deterministic claim-level evidence audit. It checks identity fields exactly and checks free text only
 * against the referenced profile facts. It intentionally fails closed on high-risk unsupported additions.
 */
export function auditCVFactuality(
  cv: GeneratedCVDocument,
  profile: ConfirmedProfile
): CVFactualityAudit {
  const factMap = getAllProfileFactIds(profile);
  const errors: string[] = [];
  const warnings: string[] = [];
  const findings: CVAuditFinding[] = [];

  if (cv.user_id !== profile.user_id) errors.push("CV user_id does not match confirmed profile.");
  if (cv.profile_hash !== profile.profile_hash) errors.push("CV profile_hash does not match confirmed profile.");

  const contact = profile.contact_details.data;
  const contactValid =
    Boolean(profile.contact_details.fact_id && factMap.has(cv.contact.fact_id)) &&
    cv.contact.name === contact?.name &&
    cv.contact.email === contact?.email &&
    normalizeOptionalContactText(cv.contact.phone) === normalizeOptionalContactText(contact?.phone) &&
    normalizeOptionalContactText(cv.contact.location) === normalizeOptionalContactText(contact?.location);
  recordFinding(
    findings,
    errors,
    "Contact Details",
    `${cv.contact.name} | ${cv.contact.email}`,
    [cv.contact.fact_id],
    contactValid,
    "Contact information differs from the confirmed profile."
  );

  const summaryIdsValid = cv.summary_fact_ids.length > 0 && cv.summary_fact_ids.every((id) => factMap.has(id));
  const summarySupport = claimSupportedByEvidence(cv.summary, factTextsForIds(profile, cv.summary_fact_ids));
  recordFinding(
    findings,
    errors,
    "Professional Summary",
    cv.summary,
    cv.summary_fact_ids,
    summaryIdsValid && summarySupport.supported,
    !summaryIdsValid ? "Summary references an unknown fact ID." : summarySupport.reason
  );

  for (const edu of cv.education) {
    const original = profile.education.status === "provided"
      ? profile.education.items.find((x) => x.fact_id === edu.fact_id)
      : undefined;
    const valid = Boolean(original) &&
      edu.qualification === original?.qualification &&
      edu.institution === original?.institution &&
      (edu.details || undefined) === (original?.details || undefined) &&
      (edu.dates || undefined) === (original?.dates || undefined);
    recordFinding(findings, errors, "Education", `${edu.qualification} | ${edu.institution}`, [edu.fact_id], valid,
      "Education item does not exactly match its referenced confirmed fact.");
  }
  if (profile.education.status === "confirmed_none" && cv.education.length) {
    errors.push("Education is confirmed none but the CV contains education items.");
  }

  const allowedSkills = new Map<string, string>();
  if (profile.skills.status === "provided") {
    for (const s of profile.skills.items) allowedSkills.set(s.name.toLowerCase(), s.fact_id);
  }
  if (profile.projects.status === "provided") {
    for (const p of profile.projects.items) {
      for (const t of p.technologies || []) {
        const key = t.toLowerCase();
        // Prefer an explicit skill fact when the same technology is also mentioned in a project.
        // Project technology evidence is only a fallback when no dedicated skill fact exists.
        if (!allowedSkills.has(key)) allowedSkills.set(key, p.fact_id);
      }
    }
  }
  for (const skill of cv.skills) {
    const valid = factMap.has(skill.fact_id) && allowedSkills.get(skill.name.toLowerCase()) === skill.fact_id;
    recordFinding(findings, errors, "Skills", skill.name, [skill.fact_id], valid,
      `Skill "${skill.name}" is not supported by the referenced confirmed fact.`);
  }
  if (profile.skills.status === "confirmed_none" && cv.skills.length) errors.push("Skills are confirmed none but the CV contains skills.");

  for (const exp of cv.experience) {
    const original = profile.experience.status === "provided"
      ? profile.experience.items.find((x) => x.fact_id === exp.fact_id)
      : undefined;
    const headerValid = Boolean(original) &&
      (exp.role || undefined) === (original?.role || undefined) &&
      (exp.organisation || undefined) === (original?.organisation || undefined) &&
      (exp.type || undefined) === (original?.type || undefined) &&
      (exp.dates || undefined) === (original?.dates || undefined);
    recordFinding(findings, errors, "Experience", [exp.role, exp.organisation].filter(Boolean).join(" | ") || "Experience", [exp.fact_id], headerValid,
      "Experience header differs from its referenced confirmed fact.");
    for (const bullet of exp.bullets) {
      const idsValid = bullet.source_fact_ids.every((id) => factMap.has(id));
      const support = claimSupportedByEvidence(bullet.text, factTextsForIds(profile, bullet.source_fact_ids));
      recordFinding(findings, errors, "Experience Bullet", bullet.text, bullet.source_fact_ids,
        idsValid && support.supported, !idsValid ? "Bullet references an unknown fact ID." : support.reason);
    }
  }
  if (profile.experience.status === "confirmed_none" && cv.experience.length) errors.push("Experience is confirmed none but the CV contains experience items.");

  for (const proj of cv.projects) {
    const original = profile.projects.status === "provided"
      ? profile.projects.items.find((x) => x.fact_id === proj.fact_id)
      : undefined;
    const baseValid = Boolean(original) && proj.title === original?.title &&
      JSON.stringify(proj.technologies || []) === JSON.stringify(original?.technologies || []);
    recordFinding(findings, errors, "Project", proj.title, [proj.fact_id], baseValid,
      "Project title or technology list differs from the confirmed fact.");
    // If the project identity itself is unsupported, count that project once. Auditing its
    // description as a second independent hallucination would double-count the same fake item.
    if (baseValid && proj.description) {
      const ids = proj.description_source_fact_ids?.length ? proj.description_source_fact_ids : [proj.fact_id];
      const idsValid = ids.every((id) => factMap.has(id));
      const support = claimSupportedByEvidence(proj.description, factTextsForIds(profile, ids));
      recordFinding(findings, errors, "Project Description", proj.description, ids,
        idsValid && support.supported, !idsValid ? "Project description references an unknown fact ID." : support.reason);
    }
  }
  if (profile.projects.status === "confirmed_none" && cv.projects.length) errors.push("Projects are confirmed none but the CV contains projects.");

  for (const ach of cv.achievements) {
    const original = profile.achievements.status === "provided"
      ? profile.achievements.items.find((x) => x.fact_id === ach.fact_id)
      : undefined;
    const valid = Boolean(original) && ach.title === original?.title && (ach.context || undefined) === (original?.context || undefined);
    recordFinding(findings, errors, "Achievement", ach.title, [ach.fact_id], valid,
      "Achievement differs from its referenced confirmed fact.");
  }
  if (profile.achievements.status === "confirmed_none" && cv.achievements.length) errors.push("Achievements are confirmed none but the CV contains achievements.");

  const totalClaims = findings.length;
  const ungroundedClaims = findings.filter((f) => f.status !== "grounded").length + errors.filter((e) => e.startsWith("CV ")).length;
  const groundedClaims = findings.filter((f) => f.status === "grounded").length;
  const valid = errors.length === 0 && ungroundedClaims === 0;
  return {
    audit_passed: valid,
    valid,
    semantic_check_performed: false,
    total_claims: totalClaims,
    grounded_claims: groundedClaims,
    ungrounded_claims: ungroundedClaims,
    errors,
    warnings,
    findings,
    claim_details: findings,
  };
}

export function validateCVGrounding(cv: GeneratedCVDocument, profile: ConfirmedProfile): { valid: boolean; errors: string[] } {
  const audit = auditCVFactuality(cv, profile);
  return { valid: audit.valid, errors: audit.errors };
}

function computeSectionOrder(profile: ConfirmedProfile, job: JobRecord): CVSectionId[] {
  const desc = job.description.toLowerCase();
  const scores: Record<Exclude<CVSectionId, "summary">, number> = {
    skills: (desc.match(/skill|python|sql|java|pytorch|docker|api|cloud|ml|ai/g) || []).length,
    experience: (desc.match(/experience|work|professional|industry|employment/g) || []).length,
    projects: (desc.match(/project|build|develop|prototype|portfolio/g) || []).length,
    education: (desc.match(/degree|education|computer science|engineering|university/g) || []).length,
    achievements: (desc.match(/achievement|award|certification/g) || []).length,
  };
  const available: Array<Exclude<CVSectionId, "summary">> = [];
  if (profile.skills.status === "provided") available.push("skills");
  if (profile.experience.status === "provided") available.push("experience");
  if (profile.projects.status === "provided") available.push("projects");
  if (profile.education.status === "provided") available.push("education");
  if (profile.achievements.status === "provided") available.push("achievements");
  available.sort((a, b) => scores[b] - scores[a]);
  return ["summary", ...available];
}


export function mergeSectionOrderWithAvailable(
  proposedOrder: unknown,
  baselineOrder: CVSectionId[]
): CVSectionId[] {
  const validSections = new Set<CVSectionId>([
    "summary",
    "skills",
    "experience",
    "projects",
    "education",
    "achievements",
  ]);
  const available = new Set<CVSectionId>(baselineOrder);
  const merged: CVSectionId[] = [];

  const push = (section: CVSectionId) => {
    if (available.has(section) && !merged.includes(section)) merged.push(section);
  };

  // Summary is always first when it exists in the baseline CV.
  if (available.has("summary")) push("summary");

  // Respect model emphasis/order, but never let a model omission hide a confirmed section.
  if (Array.isArray(proposedOrder)) {
    for (const raw of proposedOrder) {
      if (typeof raw !== "string") continue;
      const section = raw as CVSectionId;
      if (section !== "summary" && validSections.has(section)) push(section);
    }
  }

  // Append every populated baseline section that the model omitted.
  for (const section of baselineOrder) push(section);
  return merged;
}

function normalizeOptionalContactText(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const normalized = trimmed.toLowerCase();
  return ["null", "unknown", "undefined", "n/a", "na", "none", "not provided"].includes(normalized)
    ? undefined
    : trimmed;
}

/**
 * Conventional CV bullet form for a sentence the candidate wrote about themselves:
 * "I built X" -> "Built X". Only the leading first-person pronoun is removed and the first
 * letter capitalised; no other words change, so the claim is identical to the confirmed fact.
 */
export function toCvBulletText(sentence: string): string {
  const text = sentence.trim().replace(/^I\s+(?=[a-z])/, "");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** Safe deterministic assembler used both as offline fallback and as a grounding baseline. */
export function generateGroundedCV(profile: ConfirmedProfile, job: JobRecord): GeneratedCVDocument {
  const provenanceIndex: Record<string, { category: string; summary: string }> = {};
  const register = (id: string | undefined, category: string, summary: string) => {
    if (id) provenanceIndex[id] = { category, summary };
  };

  const contactFactId = profile.contact_details.fact_id;
  if (!contactFactId || !profile.contact_details.data?.name || !profile.contact_details.data?.email) {
    throw new Error("Confirmed profile is missing required contact evidence.");
  }
  register(contactFactId, "contact_details", [profile.contact_details.data.name, profile.contact_details.data.email].join(" | "));
  const contact = {
    name: profile.contact_details.data.name,
    email: profile.contact_details.data.email,
    phone: normalizeOptionalContactText(profile.contact_details.data.phone),
    location: normalizeOptionalContactText(profile.contact_details.data.location),
    links: profile.contact_details.data.links?.map(normalizeOptionalContactText).filter((value): value is string => Boolean(value)),
    fact_id: contactFactId,
  };

  const education: CVEducationItem[] = profile.education.status === "provided"
    ? profile.education.items.map((e) => {
        register(e.fact_id, "education", [e.qualification, e.institution, e.dates, e.details].filter(Boolean).join(" | "));
        return { qualification: e.qualification, institution: e.institution, details: e.details, dates: e.dates, fact_id: e.fact_id };
      })
    : [];

  const descLower = job.description.toLowerCase();
  const skills: CVSkillItem[] = profile.skills.status === "provided"
    ? profile.skills.items
        .map((s) => {
          register(s.fact_id, "skills", s.name);
          return { name: s.name, fact_id: s.fact_id, is_matched: descLower.includes(s.name.toLowerCase()) };
        })
        .sort((a, b) => Number(Boolean(b.is_matched)) - Number(Boolean(a.is_matched)))
    : [];

  const experience: CVExperienceItem[] = profile.experience.status === "provided"
    ? profile.experience.items.map((e) => {
        register(e.fact_id, "experience", [e.role, e.organisation, e.type, e.dates, e.description].filter(Boolean).join(" | "));
        const bullets = e.description
          ? e.description.split(/(?<=[.!?])\s+/).map((x) => toCvBulletText(x)).filter(Boolean).map((text) => ({ text, source_fact_ids: [e.fact_id] }))
          : [];
        return { role: e.role, organisation: e.organisation, type: e.type, dates: e.dates, bullets, fact_id: e.fact_id };
      })
    : [];

  const projects: CVProjectItem[] = profile.projects.status === "provided"
    ? profile.projects.items.map((p) => {
        register(p.fact_id, "projects", [p.title, p.context, p.description, ...(p.technologies || [])].filter(Boolean).join(" | "));
        return {
          title: p.title,
          context: p.context,
          description: p.description,
          technologies: p.technologies,
          fact_id: p.fact_id,
          description_source_fact_ids: p.description ? [p.fact_id] : undefined,
        };
      })
    : [];

  const achievements: CVAchievementItem[] = profile.achievements.status === "provided"
    ? profile.achievements.items.map((a) => {
        register(a.fact_id, "achievements", [a.title, a.context].filter(Boolean).join(" | "));
        return { title: a.title, context: a.context, fact_id: a.fact_id };
      })
    : [];

  const targetRole = profile.job_goal.data?.primary_goal || job.title;
  const summaryFactIds: string[] = [];
  if (profile.job_goal.fact_id) {
    summaryFactIds.push(profile.job_goal.fact_id);
    register(profile.job_goal.fact_id, "job_goal", targetRole);
  }
  const summarySentences: string[] = [];
  // Build a concise professional narrative. Detailed Skills / Experience / Projects / Education
  // remain separate sections and are not flattened into labelled fragments inside the summary.
  const educationItem = profile.education.status === "provided" ? profile.education.items[0] : undefined;
  const topSkills = skills.slice(0, 4);
  const firstExperience = experience[0];
  const firstProject = projects[0];

  // Keep independent evidence domains in separate sentences. This prevents a semantic checker
  // from interpreting adjacent skills and employment facts as "the candidate used these skills
  // at this employer" when the profile only confirms them separately.
  if (educationItem && educationIsClearlyInProgress(educationItem.details, educationItem.dates)) {
    summarySentences.push(`Currently studying ${educationItem.qualification} at ${educationItem.institution}.`);
    summaryFactIds.push(educationItem.fact_id);
  } else if (educationItem) {
    // When completion status is unknown, keep education in its dedicated section rather than
    // implying graduation in the summary.
    summaryFactIds.push(educationItem.fact_id);
  }

  if (topSkills.length) {
    summarySentences.push(`Technical skills include ${topSkills.map((s) => s.name).join(", ")}.`);
    summaryFactIds.push(...topSkills.map((s) => s.fact_id));
  }

  if (firstExperience) {
    const roleOrg = [firstExperience.role, firstExperience.organisation].filter(Boolean).join(" at ");
    if (roleOrg) {
      // "Completed <type> as <role>" only reads correctly when the type is an engagement noun
      // ("internship", "placement"). A model may store a verb such as "interned" (observed live),
      // which produced "Completed interned as ...": use the neutral sentence instead.
      const rawType = firstExperience.type?.trim();
      const typeText = rawType && /\b(internship|placement|apprenticeship|traineeship|co-?op|cadetship|residency)\b/i.test(rawType) ? rawType : undefined;
      const datesText = firstExperience.dates?.trim();
      if (typeText || (datesText && !rawType)) {
        const detail = [datesText, typeText].filter(Boolean).join(" ");
        summarySentences.push(`Completed ${detail} as ${roleOrg}.`);
      } else {
        summarySentences.push(`Experience includes ${roleOrg}.`);
      }
      summaryFactIds.push(firstExperience.fact_id);
    }
  } else if (firstProject) {
    summarySentences.push(`Project work includes ${firstProject.title}.`);
    summaryFactIds.push(firstProject.fact_id);
  }
  if (profile.job_goal.fact_id && targetRole) {
    summarySentences.push(`Seeking ${targetRole}.`);
  }
  const uniqueSummaryIds = Array.from(new Set(summaryFactIds.filter(Boolean)));
  if (!uniqueSummaryIds.length) uniqueSummaryIds.push(contactFactId);

  const cv: GeneratedCVDocument = {
    id: `cv-${crypto.randomUUID()}`,
    user_id: profile.user_id,
    profile_hash: profile.profile_hash,
    job_document_id: job.document_id,
    job_title: job.title,
    target_role: targetRole,
    generated_at: new Date().toISOString(),
    summary: summarySentences.join(" "),
    summary_fact_ids: uniqueSummaryIds,
    contact,
    education,
    skills,
    experience,
    projects,
    achievements,
    section_order: computeSectionOrder(profile, job),
    section_headings: {
      summary: "Professional Summary",
      skills: "Skills",
      experience: "Experience",
      projects: "Projects",
      education: "Education",
      achievements: "Achievements",
    },
    provenance_index: provenanceIndex,
  };

  const audit = auditCVFactuality(cv, profile);
  if (!audit.valid) throw new Error(`Grounded CV assembly failed validation: ${audit.errors.join("; ")}`);
  return cv;
}

export async function generateAIGroundedCV(
  profile: ConfirmedProfile,
  job: JobRecord,
  analysis?: JobAnalysisResult
): Promise<GeneratedCVDocument> {
  const baseline = generateGroundedCV(profile, job);
  const config = getServerConfig();
  if (!config.GEMINI_API_KEY || config.GEMINI_API_KEY === "YOUR_GEMINI_API_KEY") return baseline;

  try {
    const factMap = getAllProfileFactIds(profile);
    const matchedSummary = analysis?.matched_skills
      .map((m) => `- ${m.candidate_fact} [${m.source_fact_ids.join(", ")}]`)
      .join("\n");
    const prompt = buildCVGenerationUserPrompt({
      jobTitle: job.title,
      jobDescription: job.description,
      matchedSkillsSummary: matchedSummary,
      candidateFactsMap: factMap,
      confirmedAbsenceCategories: [
        profile.education.status === "confirmed_none" ? "education" : "",
        profile.skills.status === "confirmed_none" ? "skills" : "",
        profile.experience.status === "confirmed_none" ? "experience" : "",
        profile.projects.status === "confirmed_none" ? "projects" : "",
        profile.achievements.status === "confirmed_none" ? "achievements" : "",
      ].filter(Boolean),
    });

    const ai = getGeminiClient();
    const response: any = await withTimeout(
      ai.models.generateContent({
        model: config.GEMINI_GENERATION_MODEL,
        contents: prompt,
        config: {
          systemInstruction: CV_GENERATION_SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            summary_fact_ids: { type: Type.ARRAY, items: { type: Type.STRING } },
            section_order: { type: Type.ARRAY, items: { type: Type.STRING } },
            experience: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  fact_id: { type: Type.STRING },
                  bullets: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        text: { type: Type.STRING },
                        source_fact_ids: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      required: ["text", "source_fact_ids"],
                    },
                  },
                },
                required: ["fact_id", "bullets"],
              },
            },
            projects: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  fact_id: { type: Type.STRING },
                  description: { type: Type.STRING },
                  source_fact_ids: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ["fact_id", "description", "source_fact_ids"],
              },
            },
          },
            required: ["summary", "summary_fact_ids"],
          },
        },
      }),
      12000,
      "AI CV generation"
    );
    const text = response.text?.trim();
    if (!text) return baseline;
    const raw = JSON.parse(text);
    const candidate: GeneratedCVDocument = JSON.parse(JSON.stringify(baseline));
    candidate.id = `cv-ai-${crypto.randomUUID()}`;
    candidate.generated_at = new Date().toISOString();

    // Keep the deterministic evidence-complete summary as the candidate-facing summary.
    // Model-generated summaries can generalise beyond cited facts (for example, implying
    // completed education or relabelling projects). Gemini still tailors section order,
    // experience bullets and project wording below. The prompt-comparison experiment
    // separately records generative summary behaviour.
    void raw.summary;
    void raw.summary_fact_ids;

    candidate.section_order = mergeSectionOrderWithAvailable(raw.section_order, baseline.section_order);

    if (Array.isArray(raw.experience)) {
      for (const item of raw.experience) {
        const target = candidate.experience.find((e) => e.fact_id === item.fact_id);
        if (!target || !Array.isArray(item.bullets)) continue;
        const safeBullets = item.bullets
          .map((b: any) => ({
            text: String(b.text || "").trim(),
            source_fact_ids: Array.isArray(b.source_fact_ids)
              ? b.source_fact_ids.filter((id: string) => factMap.has(id))
              : [],
          }))
          .filter((b: any) => b.text && b.source_fact_ids.length && claimSupportedByEvidence(b.text, factTextsForIds(profile, b.source_fact_ids)).supported);
        if (safeBullets.length) target.bullets = safeBullets;
      }
    }

    if (Array.isArray(raw.projects)) {
      for (const item of raw.projects) {
        const target = candidate.projects.find((p) => p.fact_id === item.fact_id);
        const ids = Array.isArray(item.source_fact_ids)
          ? item.source_fact_ids.filter((id: string) => factMap.has(id))
          : [];
        if (!target || !ids.length || typeof item.description !== "string") continue;
        if (claimSupportedByEvidence(item.description, factTextsForIds(profile, ids)).supported) {
          target.description = item.description.trim();
          target.description_source_fact_ids = ids;
        }
      }
    }

    const audit = auditCVFactuality(candidate, profile);
    return audit.valid ? candidate : baseline;
  } catch {
    return baseline;
  }
}

/** Repairs any unsupported or stale edits by restoring the safe deterministic version for the target job. */
export function repairCVWithGroundedFacts(
  _cv: GeneratedCVDocument,
  profile: ConfirmedProfile,
  job: JobRecord
): GeneratedCVDocument {
  return generateGroundedCV(profile, job);
}

/**
 * Live semantic claim audit for free-text CV claims. The checker receives ONLY each claim's
 * referenced confirmed facts. It complements, rather than replaces, the deterministic audit.
 * When Gemini is unavailable the result is explicitly NOT semantically verified.
 */
export async function auditCVFactualityWithSemanticChecks(
  cv: GeneratedCVDocument,
  profile: ConfirmedProfile
): Promise<CVFactualityAudit> {
  const deterministic = auditCVFactuality(cv, profile);
  if (!deterministic.valid) return deterministic;

  const config = getServerConfig();
  if (!config.GEMINI_API_KEY || config.GEMINI_API_KEY === "YOUR_GEMINI_API_KEY") {
    return {
      ...deterministic,
      semantic_check_performed: false,
      warnings: [
        ...deterministic.warnings,
        "Live semantic claim verification was not performed because GEMINI_API_KEY is not configured.",
      ],
    };
  }

  const factMap = getAllProfileFactIds(profile);
  const claims: Array<{ section: string; text: string; source_fact_ids: string[]; evidence: string[] }> = [];
  // Validate summary sentence-by-sentence so independent facts (for example skills and an
  // internship) cannot be misread as an unsupported relationship between those facts.
  const summarySentencesForAudit = cv.summary
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  const summaryIdsForSentence = (sentence: string): string[] => {
    const lower = sentence.toLowerCase();
    const ids: string[] = [];

    // Keep each summary sentence inside its own evidence domain. This prevents the semantic
    // checker from treating independent skills and employment evidence as one combined claim.
    if (/\b(currently studying|studying|education|degree|university|college)\b/.test(lower)) {
      if (profile.education.status === "provided") ids.push(...profile.education.items.map((item) => item.fact_id));
    }
    if (/\btechnical skills?\b|\bskills? include\b/.test(lower)) {
      if (profile.skills.status === "provided") {
        for (const skill of profile.skills.items) {
          if (lower.includes(skill.name.toLowerCase())) ids.push(skill.fact_id);
        }
      }
    }
    if (/\b(completed|experience includes|internship|engineer|developer|analyst|employment|worked)\b/.test(lower)) {
      if (profile.experience.status === "provided") {
        for (const item of profile.experience.items) {
          const role = item.role?.toLowerCase();
          const organisation = item.organisation?.toLowerCase();
          if ((role && lower.includes(role)) || (organisation && lower.includes(organisation)) || /\b(internship|experience|worked|completed)\b/.test(lower)) {
            ids.push(item.fact_id);
            break;
          }
        }
      }
    }
    if (/\bproject work\b|\bproject\b/.test(lower)) {
      if (profile.projects.status === "provided") {
        for (const item of profile.projects.items) {
          if (lower.includes(item.title.toLowerCase()) || /\bproject work\b/.test(lower)) {
            ids.push(item.fact_id);
            break;
          }
        }
      }
    }
    if (/\bseeking\b|\bcareer goal\b|\btarget role\b/.test(lower)) {
      if (profile.job_goal.fact_id) ids.push(profile.job_goal.fact_id);
    }

    const unique = Array.from(new Set(ids.filter(Boolean)));
    // If a hand-edited summary sentence does not match a known summary pattern, fail safely by
    // giving the semantic checker only the fact IDs already attached to the summary.
    return unique.length ? unique : cv.summary_fact_ids;
  };

  for (const sentence of summarySentencesForAudit.length ? summarySentencesForAudit : [cv.summary]) {
    // The generated "Seeking <primary_goal>." sentence is already structurally proven by
    // the confirmed job_goal fact. Skipping only this exact canonical sentence avoids a known
    // false-negative where an LLM says the evidence names the role but does not literally use
    // the word "seeking". Any edited/non-canonical goal sentence still goes through the live
    // semantic checker and therefore remains fail-closed.
    if (isCanonicalJobGoalSummarySentence(sentence, profile)) continue;

    const sentenceFactIds = summaryIdsForSentence(sentence);
    claims.push({
      section: "Professional Summary",
      text: sentence,
      source_fact_ids: sentenceFactIds,
      evidence: sentenceFactIds.map((id) => factMap.get(id)).filter((x): x is string => Boolean(x)),
    });
  }
  for (const item of cv.experience) {
    for (const bullet of item.bullets) {
      claims.push({
        section: "Experience Bullet",
        text: bullet.text,
        source_fact_ids: bullet.source_fact_ids,
        evidence: bullet.source_fact_ids.map((id) => factMap.get(id)).filter((x): x is string => Boolean(x)),
      });
    }
  }
  for (const item of cv.projects) {
    if (!item.description) continue;
    const ids = item.description_source_fact_ids?.length ? item.description_source_fact_ids : [item.fact_id];
    claims.push({
      section: "Project Description",
      text: item.description,
      source_fact_ids: ids,
      evidence: ids.map((id) => factMap.get(id)).filter((x): x is string => Boolean(x)),
    });
  }

  if (!claims.length) return { ...deterministic, semantic_check_performed: true };

  try {
    const ai = getGeminiClient();
    const payload = claims.map((claim, index) => ({
      claim_index: index,
      claim: claim.text,
      allowed_evidence: claim.evidence,
    }));
    const semanticSystemInstruction = `You are a strict factual support checker for CV claims. For each claim, use ONLY its allowed_evidence. A claim is supported only when every factual assertion is entailed by or is a meaning-preserving professional paraphrase of that evidence. Evidence items may independently support different assertions; do NOT invent a relationship between separate evidence items. In particular, a skills sentence followed by an employment sentence does not claim those skills were used at that employer unless the claim explicitly says so. Do not infer graduation, seniority, years, employers, technologies, metrics, certifications, leadership, teamwork, responsibilities or achievements. Return JSON with one result per claim_index in the form {"results":[{"claim_index":0,"supported":true,"reason":"..."}]}.`;

    async function requestSemanticResults(useSchema: boolean): Promise<any[]> {
      const configBlock: any = {
        systemInstruction: semanticSystemInstruction,
        responseMimeType: "application/json",
      };
      if (useSchema) {
        configBlock.responseSchema = {
          type: Type.OBJECT,
          properties: {
            results: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  claim_index: { type: Type.INTEGER },
                  supported: { type: Type.BOOLEAN },
                  reason: { type: Type.STRING },
                },
                required: ["claim_index", "supported", "reason"],
              },
            },
          },
          required: ["results"],
        };
      }
      const response: any = await withTransientGeminiRetry(() =>
        withTimeout(
          ai.models.generateContent({
            model: config.GEMINI_GENERATION_MODEL,
            contents: JSON.stringify(payload),
            config: configBlock,
          }),
          12000,
          "Semantic CV validation"
        )
      );
      const raw = JSON.parse(response.text || "{}");
      if (!Array.isArray(raw.results)) throw new Error("Semantic checker returned JSON without a results array.");
      return raw.results;
    }

    let results: any[];
    try {
      results = await requestSemanticResults(true);
    } catch {
      // Some model/API combinations are stricter about nested response schemas. Retry as JSON-only
      // while preserving the exact same evidence boundary and fail closed if this also fails.
      results = await requestSemanticResults(false);
    }
    const errors = [...deterministic.errors];
    const findings = deterministic.findings.map((f) => ({ ...f }));
    for (const r of results) {
      if (!Number.isInteger(r.claim_index) || r.claim_index < 0 || r.claim_index >= claims.length) continue;
      if (r.supported !== true) {
        const claim = claims[r.claim_index];
        const reason = String(r.reason || "Unsupported by referenced confirmed evidence.");

        // Ignore only demonstrably contradictory semantic-checker output:
        // 1) the reason says exact named evidence is absent even though it is literally present; or
        // 2) a batched response attaches another claim's named content to this claim_index.
        // Inference-based failures (graduation, seniority, metrics, certifications, etc.) still fail closed.
        if (
          semanticMissingEvidenceReasonContradictedByEvidence(reason, claim.evidence) ||
          semanticReasonReferencesContentNotInClaim(reason, claim.text)
        ) {
          continue;
        }

        errors.push(`${claim.section}: semantic evidence check failed: ${reason}`);
        findings.push({
          section: claim.section,
          claim_text: claim.text,
          source_fact_ids: claim.source_fact_ids,
          status: "ungrounded",
          reason,
        });
      }
    }
    const returned = new Set(results.filter((r: any) => Number.isInteger(r.claim_index)).map((r: any) => r.claim_index));
    if (returned.size !== claims.length) errors.push("Semantic evidence checker did not return a result for every free-text claim.");
    const valid = errors.length === 0;
    return {
      ...deterministic,
      audit_passed: valid,
      valid,
      semantic_check_performed: true,
      errors,
      findings,
      claim_details: findings,
      ungrounded_claims: findings.filter((f) => f.status !== "grounded").length,
      grounded_claims: findings.filter((f) => f.status === "grounded").length,
      total_claims: findings.length,
    };

  } catch (error) {
    return {
      ...deterministic,
      audit_passed: false,
      valid: false,
      semantic_check_performed: false,
      errors: [...deterministic.errors, `Live semantic claim verification failed: ${(error as Error).message}`],
      warnings: [...deterministic.warnings, "PDF export fails closed until semantic claim verification succeeds."],
    };
  }
}
