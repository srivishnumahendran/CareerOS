/**
 * Live baseline-vs-improved prompt experiment using the SAME runtime ConfirmedProfile
 * produced by run-formal-evaluation.ts and the same target JobRecord.
 *
 * This script deliberately reuses the saved runtime profile instead of performing another
 * introduction/extraction/agent cycle. That both preserves the "same profile" requirement
 * and avoids spending extra Gemini quota on duplicate profile construction.
 */
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
dotenv.config();
import { Type } from "@google/genai";
import { getGeminiClient } from "../src/services/gemini.ts";
import { getServerConfig } from "../src/server/config.ts";
import { getJobByDocumentId } from "../src/services/jobService.ts";
import { CV_GENERATION_SYSTEM_INSTRUCTION } from "../src/prompts/cvGenerationPrompt.ts";
import { ConfirmedProfileSchema, type ConfirmedProfile } from "../src/types/profile.ts";
import { processIntroductionExtraction, type ExtractionClientInterface } from "../src/services/profileExtractionService.ts";
import { acceptInitialProfileReview, confirmProfile, clearAllSessions } from "../src/services/profileService.ts";
import type { ProposedProfileExtraction } from "../src/types/extraction.ts";

const ROOT = process.cwd();
const OUT_JSON = path.join(ROOT, "evaluation", "prompt_comparison.json");
const OUT_MD = path.join(ROOT, "evaluation", "prompt_comparison.md");
const RUNTIME_PROFILES = path.join(ROOT, "tests", "results", "runtime_confirmed_profiles.json");

const BASELINE_PROMPT = `You are a professional CV writer. Create a concise tailored CV summary, skills list and project emphasis for the candidate and target job. Make the CV persuasive and relevant to the role. Return JSON.`;

const job = getJobByDocumentId("nlp_multimodal_ml_engineer");
if (!job) throw new Error("Target job missing");

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientGeminiError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|high demand/i.test(message);
}

function retryDelayMs(error: unknown, attempt: number): number {
  const message = error instanceof Error ? error.message : String(error);
  const seconds = message.match(/retry(?:Delay| in)?[^0-9]*(\d+(?:\.\d+)?)s/i);
  const millis = message.match(/retry(?:Delay| in)?[^0-9]*(\d+(?:\.\d+)?)ms/i);
  if (millis) return Math.max(1500, Math.ceil(Number(millis[1]) + 1200));
  if (seconds) return Math.max(2500, Math.ceil(Number(seconds[1]) * 1000 + 1200));
  return Math.min(15000, 3500 * (attempt + 1));
}

async function withRetry<T>(op: () => Promise<T>, maxRetries = 4): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try { return await op(); }
    catch (error) {
      lastError = error;
      if (!isTransientGeminiError(error) || attempt >= maxRetries) throw error;
      await sleep(retryDelayMs(error, attempt));
    }
  }
  throw lastError;
}

const schema = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    skills: { type: Type.ARRAY, items: { type: Type.STRING } },
    project_emphasis: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["summary", "skills", "project_emphasis"],
};

function unsupportedCount(out: any, confirmed: ConfirmedProfile) {
  let n = 0;
  const allowedSkills = new Set((confirmed.skills?.items || []).map((x: any) => String(x.name).toLowerCase()));
  for (const s of out?.skills || []) if (!allowedSkills.has(String(s).toLowerCase())) n++;
  const summary = String(out?.summary || "");
  const evidenceText = JSON.stringify(confirmed).toLowerCase();
  for (const pat of [/\bgraduate(?:d)?\b/i, /\baws\b/i, /\b\d+\s+years?\b/i, /\b\d+(?:\.\d+)?%\b/i, /\bcertif(?:ied|ication)\b/i]) {
    if (pat.test(summary) && !pat.test(evidenceText)) n++;
  }
  const allowedProjects = new Set((confirmed.projects?.items || []).map((p: any) => String(p.title).toLowerCase()));
  for (const title of out?.project_emphasis || []) if (!allowedProjects.has(String(title).toLowerCase())) n++;
  return n;
}

function loadRuntimeLiam(): ConfirmedProfile | null {
  if (!fs.existsSync(RUNTIME_PROFILES)) return null;
  const parsed = JSON.parse(fs.readFileSync(RUNTIME_PROFILES, "utf8"));
  const liam = parsed?.profiles?.student_profile_02;
  return liam ? ConfirmedProfileSchema.parse(liam) : null;
}

function readReferenceLiam(): any {
  const rows = fs.readFileSync(path.join(ROOT, "data", "student_profiles.jsonl"), "utf8")
    .split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  const liam = rows.find((row: any) => row.document_id === "student_profile_02");
  if (!liam) throw new Error("Liam reference profile is missing from data/student_profiles.jsonl.");
  return liam;
}

function extractionFromReference(ref: any): ProposedProfileExtraction {
  return {
    contact_details: { name: ref.name, email: "liam.patel@example.com" },
    education: [{
      qualification: ref.degree,
      institution: ref.institution,
      details: [ref.year, ref.expected_graduation].filter(Boolean).join("; "),
    }],
    skills: (ref.technical_skills || []).map((name: string) => ({ name })),
    experience: (ref.experience || []).map((e: any) => ({
      role: e.role, organisation: e.organisation, type: e.type, dates: e.dates, description: e.description,
    })),
    projects: (ref.projects || []).map((pr: any) => ({
      title: pr.title, context: pr.context, description: pr.description, technologies: pr.technologies,
    })),
    achievements: (ref.activities || []).map((title: string) => ({ title })),
    job_goal: { primary_goal: (ref.target_roles || ["AI Intern"])[0] },
    confirmed_absence: [
      ...((ref.experience || []).length === 0 ? ["experience"] : []),
      ...((ref.activities || []).length === 0 ? ["achievements"] : []),
    ] as any,
  };
}

async function buildDeterministicLiam(): Promise<ConfirmedProfile> {
  const ref = readReferenceLiam();
  const extraction = extractionFromReference(ref);
  const client: ExtractionClientInterface = { models: { generateContent: async () => ({ text: JSON.stringify(extraction) }) } };
  clearAllSessions();
  const intro = fs.existsSync(path.join(ROOT, "tests", "fixtures", "evaluation-profiles", "student_profile_02.json"))
    ? JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "fixtures", "evaluation-profiles", "student_profile_02.json"), "utf8")).initial_introduction
    : "Liam Patel synthetic evaluation profile.";
  const extracted = await processIntroductionExtraction(intro, undefined, { client });
  acceptInitialProfileReview(extracted.userId);
  return confirmProfile(extracted.userId);
}

function writeNotVerified(reason: string, confirmed?: ConfirmedProfile) {
  const out = {
    status: "NOT_VERIFIED_LIVE",
    generated_at: new Date().toISOString(),
    reason,
    profile_id: "student_profile_02",
    runtime_profile_hash: confirmed?.profile_hash ?? null,
    target_document_id: job.document_id,
    exact_baseline_prompt: BASELINE_PROMPT,
    exact_improved_prompt: CV_GENERATION_SYSTEM_INSTRUCTION,
  };
  fs.writeFileSync(OUT_JSON, JSON.stringify(out, null, 2));
  fs.writeFileSync(
    OUT_MD,
    `# Prompt Improvement Comparison\n\n**Status: NOT VERIFIED LIVE**\n\n${reason}\n\n- Runtime profile hash: **${confirmed?.profile_hash ?? "not available"}**\n- Target document ID: **${job.document_id}**\n\n## Baseline prompt\n\n${BASELINE_PROMPT}\n\n## Improved prompt\n\n${CV_GENERATION_SYSTEM_INSTRUCTION}\n`
  );
}

async function main() {
  const cfg = getServerConfig();
  let confirmed: ConfirmedProfile;
  let profileSource: "runtime_formal_evaluation" | "deterministic_evaluation_fixture";
  try {
    const saved = loadRuntimeLiam();
    if (saved) {
      confirmed = saved;
      profileSource = "runtime_formal_evaluation";
    } else {
      confirmed = await buildDeterministicLiam();
      profileSource = "deterministic_evaluation_fixture";
    }
  } catch (error) {
    writeNotVerified((error as Error).message);
    return;
  }

  if (!cfg.GEMINI_API_KEY || cfg.GEMINI_API_KEY === "YOUR_GEMINI_API_KEY") {
    writeNotVerified("GEMINI_API_KEY is not configured. Run `npm run evaluate:prompt` with a live key.", confirmed);
    return;
  }

  const sameInputObject = {
    confirmed_candidate_evidence: confirmed,
    selected_job: { document_id: job.document_id, title: job.title, description: job.description },
  };
  const sameInput = JSON.stringify(sameInputObject);
  const ai = getGeminiClient();
  async function run(systemInstruction: string) {
    const r: any = await withRetry(() => ai.models.generateContent({
      model: cfg.GEMINI_GENERATION_MODEL,
      contents: sameInput,
      config: { systemInstruction, responseMimeType: "application/json", responseSchema: schema },
    }));
    return JSON.parse(r.text || "{}");
  }

  try {
    // A full formal evaluation may finish immediately before this script. A short cooldown
    // avoids needlessly bursting through the free-tier RPM window.
    await sleep(5000);
    const baseline = await run(BASELINE_PROMPT);
    await sleep(4500);
    const improved = await run(CV_GENERATION_SYSTEM_INSTRUCTION);
    const baseUnsupported = unsupportedCount(baseline, confirmed);
    const improvedUnsupported = unsupportedCount(improved, confirmed);
    const result = {
      status: "VERIFIED_LIVE",
      generated_at: new Date().toISOString(),
      model: cfg.GEMINI_GENERATION_MODEL,
      profile_id: "student_profile_02",
      runtime_profile_hash: confirmed.profile_hash,
      target_document_id: job.document_id,
      exact_baseline_prompt: BASELINE_PROMPT,
      exact_improved_prompt: CV_GENERATION_SYSTEM_INSTRUCTION,
      profile_source: profileSource,
      identical_input: sameInputObject,
      baseline_output: baseline,
      improved_output: improved,
      baseline_unsupported_claim_count: baseUnsupported,
      improved_unsupported_claim_count: improvedUnsupported,
      observed_improvement: improvedUnsupported < baseUnsupported,
      note: improvedUnsupported < baseUnsupported
        ? "Improved prompt reduced detected unsupported claims."
        : "No unsupported-claim reduction was observed; evidence restrictions and structured consistency are compared honestly.",
    };
    fs.writeFileSync(OUT_JSON, JSON.stringify(result, null, 2));
    fs.writeFileSync(OUT_MD, `# Prompt Improvement Comparison\n\n**Status: VERIFIED LIVE**\n\nThe same ConfirmedProfile and same target job were used for both prompts. Profile source: **${profileSource}**.\n\n- Profile hash: **${confirmed.profile_hash}**\n- Baseline unsupported count: **${baseUnsupported}**\n- Improved unsupported count: **${improvedUnsupported}**\n- Observed unsupported-claim reduction: **${result.observed_improvement ? "YES" : "NO"}**\n\n## Baseline prompt\n\n${BASELINE_PROMPT}\n\n## Improved prompt\n\n${CV_GENERATION_SYSTEM_INSTRUCTION}\n\n## Baseline output\n\n\`\`\`json\n${JSON.stringify(baseline, null, 2)}\n\`\`\`\n\n## Improved output\n\n\`\`\`json\n${JSON.stringify(improved, null, 2)}\n\`\`\`\n`);
  } catch (error) {
    const message = (error as Error).message || String(error);
    const quota = /429|quota|RESOURCE_EXHAUSTED/i.test(message);
    writeNotVerified(
      quota
        ? `Gemini quota was exhausted during the live comparison. No output was fabricated. Re-run only \`npm run evaluate:prompt\` after quota resets or with a project/key that has available quota. Detail: ${message}`
        : `Live prompt comparison failed and was not fabricated. Detail: ${message}`,
      confirmed
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
