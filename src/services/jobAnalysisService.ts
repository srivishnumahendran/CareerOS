import { Type } from "@google/genai";
import { ConfirmedProfile } from "../types/profile.ts";
import { JobRecord } from "../types/schemas.ts";
import {
  JobAnalysisResult,
  MatchedSkill,
  MissingRequirement,
} from "../types/jobAnalysis.ts";
import { getGeminiClient } from "./gemini.ts";
import { withTimeout } from "./asyncUtils.ts";
import { getServerConfig } from "../server/config.ts";

/** Canonical, source-backed textual description for every candidate fact ID. */
export function getAllProfileFactIds(profile: ConfirmedProfile): Map<string, string> {
  const factMap = new Map<string, string>();

  if (profile.contact_details.fact_id && profile.contact_details.data) {
    const parts = [
      profile.contact_details.data.name,
      profile.contact_details.data.email,
      profile.contact_details.data.phone,
      profile.contact_details.data.location,
      ...(profile.contact_details.data.links || []),
    ].filter(Boolean);
    factMap.set(profile.contact_details.fact_id, parts.join(" | "));
  }

  if (profile.job_goal.fact_id && profile.job_goal.data) {
    const goalParts = [
      profile.job_goal.data.primary_goal,
      ...(profile.job_goal.data.supporting_preferences || []),
    ].filter(Boolean);
    factMap.set(profile.job_goal.fact_id, goalParts.join(" | "));
  }

  for (const edu of profile.education.items) {
    factMap.set(
      edu.fact_id,
      [edu.qualification, edu.institution, edu.location, edu.dates, edu.details]
        .filter(Boolean)
        .join(" | ")
    );
  }
  for (const sk of profile.skills.items) {
    factMap.set(sk.fact_id, sk.name);
  }
  for (const exp of profile.experience.items) {
    factMap.set(
      exp.fact_id,
      [exp.role, exp.organisation, exp.type, exp.dates, exp.description]
        .filter(Boolean)
        .join(" | ")
    );
  }
  for (const proj of profile.projects.items) {
    factMap.set(
      proj.fact_id,
      [proj.title, proj.context, proj.description, ...(proj.technologies || [])]
        .filter(Boolean)
        .join(" | ")
    );
  }
  for (const ach of profile.achievements.items) {
    factMap.set(ach.fact_id, [ach.title, ach.context].filter(Boolean).join(" | "));
  }

  return factMap;
}

function extractJobClauses(description: string): string[] {
  return description
    .split(/(?<=[.;\n])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 10 && description.includes(s));
}

/** Returns a verbatim source clause or null. Never substitutes an unrelated clause. */
export function resolveVerbatimExcerpt(
  jobDescription: string,
  modelExcerpt: string
): string | null {
  if (!modelExcerpt) return null;
  const trimmed = modelExcerpt.trim();
  if (jobDescription.includes(trimmed)) return trimmed;

  const norm = (s: string) =>
    s
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const normTarget = norm(trimmed);
  for (const clause of extractJobClauses(jobDescription)) {
    if (norm(clause) === normTarget) return clause;
  }
  return null;
}

function canonicalCandidateLabel(
  sourceFactIds: string[],
  factMap: Map<string, string>
): string {
  return sourceFactIds
    .map((id) => factMap.get(id))
    .filter((v): v is string => Boolean(v && v.trim()))
    .join("; ");
}

function performDeterministicAnalysis(
  profile: ConfirmedProfile,
  job: JobRecord
): JobAnalysisResult {
  const matchedSkills: MatchedSkill[] = [];
  const missingRequirements: MissingRequirement[] = [];
  const clauses = extractJobClauses(job.description);

  const candidateSkills: Array<{ name: string; fact_id: string }> = [];
  if (profile.skills.status === "provided") {
    for (const sk of profile.skills.items) {
      candidateSkills.push({ name: sk.name, fact_id: sk.fact_id });
    }
  }
  if (profile.projects.status === "provided") {
    for (const proj of profile.projects.items) {
      for (const tech of proj.technologies || []) {
        candidateSkills.push({ name: tech, fact_id: proj.fact_id });
      }
    }
  }

  const seen = new Set<string>();
  for (const sk of candidateSkills) {
    const escaped = sk.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b${escaped}\\b`, "i");
    const clause = clauses.find((c) => re.test(c));
    const key = sk.name.toLowerCase();
    if (clause && !seen.has(key)) {
      matchedSkills.push({
        candidate_fact: sk.name,
        source_fact_ids: [sk.fact_id],
        job_requirement: clause,
        job_excerpt: clause,
      });
      seen.add(key);
    }
  }

  const requirementClauses = clauses.filter((clause) =>
    /(require|qualification|experience|degree|proficien|knowledge|skill|must|essential)/i.test(
      clause
    )
  );
  for (const clause of requirementClauses.slice(0, 8)) {
    const covered = matchedSkills.some((m) =>
      m.job_excerpt.toLowerCase() === clause.toLowerCase()
    );
    if (!covered) {
      missingRequirements.push({ requirement: clause, job_excerpt: clause });
    }
  }

  return {
    document_id: job.document_id,
    job_title: job.title,
    matched_skills: matchedSkills,
    missing_requirements: missingRequirements,
  };
}

export async function analyzeJobForProfile(
  profile: ConfirmedProfile,
  job: JobRecord
): Promise<JobAnalysisResult> {
  const factMap = getAllProfileFactIds(profile);
  const config = getServerConfig();
  const apiKey = config.GEMINI_API_KEY;

  if (!apiKey || apiKey === "YOUR_GEMINI_API_KEY") {
    return performDeterministicAnalysis(profile, job);
  }

  const ai = getGeminiClient();
  const prompt = `
Compare the confirmed candidate facts with the selected job.
Return matched candidate evidence and missing job requirements.

Rules:
- Candidate evidence may ONLY use the fact IDs below.
- job_excerpt MUST be copied verbatim from the job description.
- Never relabel a candidate fact as a different skill.
- Never turn a missing job requirement into candidate evidence.

Candidate Facts:
${Array.from(factMap.entries())
  .map(([id, text]) => `- [${id}]: ${text}`)
  .join("\n")}

Job Description:
${job.description}
`.trim();

  try {
    const response: any = await withTimeout(
      ai.models.generateContent({
        model: config.GEMINI_GENERATION_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            "You are an evidence-grounded job analysis engine. Return only schema-conforming JSON.",
          responseMimeType: "application/json",
          responseSchema: {
          type: Type.OBJECT,
          properties: {
            matched_skills: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  source_fact_ids: { type: Type.ARRAY, items: { type: Type.STRING } },
                  job_requirement: { type: Type.STRING },
                  job_excerpt: { type: Type.STRING },
                },
                required: ["source_fact_ids", "job_requirement", "job_excerpt"],
              },
            },
            missing_requirements: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  requirement: { type: Type.STRING },
                  job_excerpt: { type: Type.STRING },
                },
                required: ["requirement", "job_excerpt"],
              },
            },
          },
            required: ["matched_skills", "missing_requirements"],
          },
        },
      }),
      12000,
      "Job alignment analysis"
    );

    const text = response.text?.trim();
    if (!text) return performDeterministicAnalysis(profile, job);
    const raw = JSON.parse(text);

    const matched: MatchedSkill[] = [];
    for (const item of Array.isArray(raw.matched_skills) ? raw.matched_skills : []) {
      const ids = (item.source_fact_ids || []).filter((id: string) => factMap.has(id));
      if (ids.length === 0) continue;
      const excerpt = resolveVerbatimExcerpt(job.description, item.job_excerpt);
      if (!excerpt) continue;
      const canonical = canonicalCandidateLabel(ids, factMap);
      if (!canonical) continue;
      matched.push({
        candidate_fact: canonical,
        source_fact_ids: ids,
        job_requirement: excerpt,
        job_excerpt: excerpt,
      });
    }

    const missing: MissingRequirement[] = [];
    for (const item of Array.isArray(raw.missing_requirements)
      ? raw.missing_requirements
      : []) {
      const excerpt = resolveVerbatimExcerpt(job.description, item.job_excerpt);
      if (!excerpt) continue;
      missing.push({ requirement: excerpt, job_excerpt: excerpt });
    }

    const fallback = performDeterministicAnalysis(profile, job);
    return {
      document_id: job.document_id,
      job_title: job.title,
      matched_skills: matched.length ? matched : fallback.matched_skills,
      missing_requirements: missing.length ? missing : fallback.missing_requirements,
    };
  } catch {
    return performDeterministicAnalysis(profile, job);
  }
}
