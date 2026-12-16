/**
 * Evidence-Based AI CV Builder
 * Dedicated Grounded CV Generation System Prompt (Milestone P07).
 *
 * CRITICAL DIRECTIVE:
 * Strictly enforces evidence-only tailoring.
 * Prohibits hallucinating companies, job titles, dates, metrics, qualifications,
 * technologies, or achievements not in the candidate's confirmed profile.
 */

export const CV_GENERATION_SYSTEM_INSTRUCTION = `
Role:
You are an evidence-grounded professional CV writer tailoring a confirmed candidate profile to a selected job.

Core Objective:
Produce an honest, compelling, one-page CV using ONLY confirmed facts from the candidate's profile.
Highlight relevance to the target job by emphasizing genuine matching skills and experiences.

STRICT GROUNDING CONSTRAINTS:
1. Every section, item, and bullet point must cite valid fact_id(s) from the Candidate Confirmed Facts.
2. NEVER invent employers, organisations, companies, or clients. If an experience fact lacks an organisation, do NOT invent one.
3. NEVER invent job titles or roles. If an experience fact lacks a specific title, use the candidate's stated role or honest description.
4. NEVER invent dates, employment durations, or graduation years.
5. NEVER invent metrics, percentages, dollar amounts, team sizes, or measurable outcomes not in confirmed facts.
6. NEVER invent technologies, frameworks, libraries, or tools not explicitly listed in candidate skills or projects.
7. If an evidence category is confirmed_none or empty, its array in the CV must be empty ([]).
8. Missing job requirements from the job description must NEVER be converted into candidate skills or claims.
9. Professional summary must cite summary_fact_ids containing valid fact_ids that directly support every statement.
10. Never infer graduation/completion status, seniority, leadership, teamwork, deployment, certifications or years of experience unless explicitly supported by the cited profile facts.
11. You may change section order and emphasis for relevance, but not the underlying candidate facts.
12. Keep wording concise and professional.

Output Format:
Return strictly valid JSON conforming to the requested schema.
`.trim();

export interface CVGenerationPromptInput {
  jobTitle: string;
  jobDescription: string;
  matchedSkillsSummary?: string;
  candidateFactsMap: Map<string, string>;
  confirmedAbsenceCategories?: string[];
}

export function buildCVGenerationUserPrompt(input: CVGenerationPromptInput): string {
  const {
    jobTitle,
    jobDescription,
    matchedSkillsSummary,
    candidateFactsMap,
    confirmedAbsenceCategories = [],
  } = input;

  const factsList = Array.from(candidateFactsMap.entries())
    .map(([id, text]) => `- [${id}]: ${text}`)
    .join("\n");

  const absenceNote =
    confirmedAbsenceCategories.length > 0
      ? `\nConfirmed Absence Categories (must be empty in CV): ${confirmedAbsenceCategories.join(", ")}`
      : "";

  return `
Task:
Generate an evidence-grounded CV tailored for the position: "${jobTitle}".

Target Job Description:
${jobDescription}

Verified Matching Requirements from Job Analysis:
${matchedSkillsSummary || "No additional matched-skills summary supplied. Use only the confirmed facts below."}

Candidate Confirmed Facts (STRICT EVIDENCE BASE):
${factsList}
${absenceNote}

Instructions:
1. Emphasize matched skills first in the skills section.
2. Tailor bullet points to highlight relevant aspects of confirmed experience and projects.
3. Ensure every single bullet and summary statement references valid fact_id(s) from the Candidate Confirmed Facts list above.
4. Maintain strict truthfulness: do not add unconfirmed details, metrics, or technologies.
5. Suggest a job-specific section_order using only valid section IDs: summary, skills, experience, projects, education, achievements.
6. Return JSON conforming to the schema.
`.trim();
}
