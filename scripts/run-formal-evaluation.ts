/**
 * Formal end-to-end evaluation runner.
 *
 * IMPORTANT: This runner enters every profile through the production introduction -> review ->
 * agent -> confirmation -> retrieval -> analysis -> CV -> audit -> PDF pipeline. It never inserts
 * student_profiles.jsonl directly into runtime state. The reference file is used only to build
 * synthetic natural-language fixtures and to check factual accuracy.
 *
 * With GEMINI_API_KEY configured the run uses live Gemini extraction, Action selection, embeddings,
 * CV generation and semantic claim validation. Without a key it runs deterministic offline fallbacks
 * and labels live-dependent checks NOT VERIFIED rather than pretending they passed.
 */
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
dotenv.config();

import { ProposedProfileExtraction } from "../src/types/extraction.ts";
import { processIntroductionExtraction, type ExtractionClientInterface } from "../src/services/profileExtractionService.ts";
import {
  acceptInitialProfileReview,
  calculateProfileCompleteness,
  clearAllSessions,
  confirmProfile,
  getConfirmedProfile,
  getUserSession,
} from "../src/services/profileService.ts";
import {
  handleAgentUserTurn,
  resetAgentState,
  runAgentLoop,
  runJobRetrievalAgentStep,
} from "../src/services/agentService.ts";
import { analyzeJobForProfile } from "../src/services/jobAnalysisService.ts";
import { getJobByDocumentId } from "../src/services/jobService.ts";
import {
  auditCVFactuality,
  auditCVFactualityWithSemanticChecks,
  generateAIGroundedCV,
} from "../src/services/cvGenerationService.ts";
import { buildCVPdfDocument } from "../src/services/pdfExportService.ts";
import { getServerConfig } from "../src/server/config.ts";

const ROOT = process.cwd();
const RESULTS_DIR = path.join(ROOT, "tests", "results");
fs.mkdirSync(RESULTS_DIR, { recursive: true });

function readJsonl(file: string): any[] {
  return fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}
const refs = readJsonl(path.join(ROOT, "data", "student_profiles.jsonl"));
const ariaFixture = JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "fixtures", "evaluation-profiles", "aria_gomez.json"), "utf8"));
const refById = new Map([...refs, ariaFixture].map((x) => [x.document_id, x]));
const predictions = JSON.parse(fs.readFileSync(path.join(ROOT, "evaluation", "predictions.json"), "utf8"));
const predictionById = new Map((predictions.profiles || predictions.predictions || predictions).map((x: any) => [x.profile_id || x.document_id, x]));

function emailFor(ref: any) {
  const slug = String(ref.name).toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
  return `${slug}@example.com`;
}

function extractionFromReference(ref: any, opts: { omitAchievements?: boolean; omitJobGoal?: boolean } = {}): ProposedProfileExtraction {
  return {
    contact_details: { name: ref.name, email: emailFor(ref) },
    education: [{
      qualification: ref.degree,
      institution: ref.institution,
      details: [ref.year, ref.expected_graduation].filter(Boolean).join("; "),
    }],
    skills: (ref.technical_skills || []).map((name: string) => ({ name })),
    experience: (ref.experience || []).map((e: any) => ({
      role: e.role,
      organisation: e.organisation,
      type: e.type,
      dates: e.dates,
      description: e.description,
    })),
    projects: (ref.projects || []).map((p: any) => ({
      title: p.title,
      context: p.context,
      description: p.description,
      technologies: p.technologies,
    })),
    achievements: opts.omitAchievements ? undefined : (ref.activities || []).map((title: string) => ({ title })),
    job_goal: opts.omitJobGoal ? undefined : { primary_goal: (ref.target_roles || [])[0] },
    confirmed_absence: [
      ...((ref.experience || []).length === 0 ? ["experience"] : []),
      ...(!opts.omitAchievements && (ref.activities || []).length === 0 ? ["achievements"] : []),
    ] as any,
  };
}

function introFromReference(ref: any, opts: { omitAchievements?: boolean; omitJobGoal?: boolean } = {}): string {
  const chunks = [
    `My name is ${ref.name} and my email is ${emailFor(ref)}.`,
    `I am ${ref.year ? String(ref.year).toLowerCase() + " " : ""}studying ${ref.degree} at ${ref.institution}.`,
    `My confirmed skills are ${(ref.technical_skills || []).join(", ")}.`,
  ];
  for (const e of ref.experience || []) chunks.push(`My experience includes ${e.role} at ${e.organisation}. ${e.description}`);
  if ((ref.experience || []).length === 0) chunks.push("I have no professional work experience to add.");
  for (const p of ref.projects || []) chunks.push(`I completed the project ${p.title}. ${p.description} Technologies I used were ${(p.technologies || []).join(", ")}.`);
  if (!opts.omitAchievements) {
    if ((ref.activities || []).length) chunks.push(`An achievement or activity I want to include is: ${(ref.activities || []).join("; ")}.`);
    else chunks.push("I have no achievements to add.");
  }
  if (!opts.omitJobGoal) chunks.push(`I am looking for a ${(ref.target_roles || ["relevant graduate role"])[0]} role.`);
  return chunks.join(" ");
}

function mockClientForExtraction(extraction: ProposedProfileExtraction): ExtractionClientInterface {
  return { models: { generateContent: async () => ({ text: JSON.stringify(extraction) }) } };
}

async function startProfile(ref: any, opts: { omitAchievements?: boolean; omitJobGoal?: boolean }) {
  const config = getServerConfig();
  const live = Boolean(config.GEMINI_API_KEY && config.GEMINI_API_KEY !== "YOUR_GEMINI_API_KEY");
  const introduction = introFromReference(ref, opts);
  const initial = live
    ? await processIntroductionExtraction(introduction)
    : await processIntroductionExtraction(introduction, undefined, { client: mockClientForExtraction(extractionFromReference(ref, opts)) });
  acceptInitialProfileReview(initial.userId);
  resetAgentState(initial.userId);
  let state = await runAgentLoop(initial.userId);
  return { userId: initial.userId, state, introduction, live };
}

async function completeProfile(profileId: string) {
  const ref = refById.get(profileId);
  if (!ref) throw new Error(`Reference profile not found: ${profileId}`);
  const opts = profileId === "student_profile_03"
    ? { omitAchievements: true, omitJobGoal: true }
    : profileId === "student_profile_04"
      ? { omitJobGoal: true }
      : {};
  const started = await startProfile(ref, opts);
  let state = started.state;
  const scripted: string[] = [];
  if (profileId === "student_profile_03") {
    scripted.push("I have no achievements to add.");
    scripted.push(`I am looking for a ${(ref.target_roles || ["Data Analyst Intern"])[0]} role.`);
  } else if (profileId === "student_profile_04") {
    scripted.push(`I am looking for a ${(ref.target_roles || ["Cybersecurity Intern"])[0]} role.`);
  }
  let followUpCount = 0;
  for (const answer of scripted) {
    const report = calculateProfileCompleteness(getUserSession(started.userId)!.draft);
    if (report.complete) break;
    state = await handleAgentUserTurn(started.userId, answer);
    followUpCount += 1;
  }
  const report = calculateProfileCompleteness(getUserSession(started.userId)!.draft);
  if (!report.complete) throw new Error(`${profileId} remained incomplete: ${report.unresolved_categories.join(", ")}`);
  const confirmed = confirmProfile(started.userId);
  return { ...started, state, ref, confirmed, followUpCount };
}

async function evaluateOne(profileId: string) {
  const completed = await completeProfile(profileId);
  const retrievalStep = await runJobRetrievalAgentStep(completed.userId);
  const retrieval = retrievalStep.retrieval;
  const pred: any = predictionById.get(profileId);
  const expected = pred?.expected_primary_document_id || null;
  const actualTop3 = retrieval.retrieved_jobs.map((j) => j.document_id);
  const expectedRank = expected ? actualTop3.indexOf(expected) + 1 : 0;
  const selectedId = expected && actualTop3.includes(expected) ? expected : actualTop3[0];
  const job = getJobByDocumentId(selectedId)!;
  const analysis = await analyzeJobForProfile(completed.confirmed, job);
  const cv = await generateAIGroundedCV(completed.confirmed, job, analysis);
  const deterministicAudit = auditCVFactuality(cv, completed.confirmed);
  const semanticAudit = await auditCVFactualityWithSemanticChecks(cv, completed.confirmed);
  const pdf = buildCVPdfDocument(cv);
  const pdfPath = path.join(RESULTS_DIR, `${profileId}_${selectedId}.pdf`);
  fs.writeFileSync(pdfPath, Buffer.from(pdf.output("arraybuffer")));
  const profileTrace = completed.state.trace;
  const profileToolTrace = profileTrace.filter((e) => e.tool === "profile_tool");
  return {
    profile_id: profileId,
    name: completed.ref.name,
    execution_mode: completed.live ? "live_gemini" : "offline_test_fallback",
    user_id: completed.userId,
    follow_up_count: completed.followUpCount,
    profile_hash: completed.confirmed.profile_hash,
    profile_complete: true,
    agent_trace: profileTrace,
    profile_tool_observations: profileToolTrace.map((e) => e.observation),
    retrieval_tool_trace: retrievalStep.trace_event,
    embedding_backend: retrieval.embedding_backend,
    expected_primary_document_id: expected,
    actual_top_3: actualTop3,
    similarity_scores: retrieval.retrieved_jobs.map((j) => j.similarity_score),
    expected_primary_rank: expectedRank || null,
    expected_primary_in_top_3: Boolean(expectedRank),
    top_3_overlap: pred?.plausible_top_3 ? actualTop3.filter((id) => pred.plausible_top_3.includes(id)).length : null,
    selected_document_id: selectedId,
    matched_skills: analysis.matched_skills,
    missing_requirements: analysis.missing_requirements,
    cv_id: cv.id,
    cv_profile_hash: cv.profile_hash,
    unsupported_claim_count: deterministicAudit.ungrounded_claims,
    deterministic_cv_audit_passed: deterministicAudit.valid,
    semantic_cv_audit_status: semanticAudit.semantic_check_performed ? (semanticAudit.valid ? "PASS" : "FAIL") : "NOT_VERIFIED",
    semantic_cv_audit_errors: semanticAudit.errors,
    semantic_cv_audit_warnings: semanticAudit.warnings,
    pdf_file: path.relative(ROOT, pdfPath),
    pdf_generated: fs.statSync(pdfPath).size > 0,
  };
}

async function main() {
  clearAllSessions();
  const ids = ["student_profile_01", "student_profile_02", "student_profile_03", "student_profile_04", "student_profile_05", "student_profile_06_cv"];
  const results = [];
  const runtimeConfirmedProfiles: Record<string, unknown> = {};
  for (const id of ids) {
    const evaluated = await evaluateOne(id);
    results.push(evaluated);
    const confirmed = getConfirmedProfile(evaluated.user_id);
    if (confirmed) runtimeConfirmedProfiles[id] = confirmed;
  }
  fs.writeFileSync(
    path.join(RESULTS_DIR, "runtime_confirmed_profiles.json"),
    JSON.stringify({ generated_at: new Date().toISOString(), profiles: runtimeConfirmedProfiles }, null, 2)
  );
  const output = {
    generated_at: new Date().toISOString(),
    note: "Runtime pipeline evaluation. Live-dependent checks are explicitly labelled when Gemini is unavailable.",
    required_follow_up_expectations: {
      student_profile_01: 0,
      student_profile_02: 0,
      student_profile_03: ">=2",
      student_profile_04: ">=1",
      student_profile_05: 0,
    },
    results,
  };
  fs.writeFileSync(path.join(RESULTS_DIR, "end_to_end_results.json"), JSON.stringify(output, null, 2));
  const md = [
    "# End-to-End Evaluation Results",
    "",
    `Generated: ${output.generated_at}`,
    "",
    "The harness enters each user through the production introduction/review/agent workflow. Live-dependent checks are marked explicitly.",
    "",
    "| Profile | Mode | Follow-ups | Complete | Expected job in top 3 | Retrieval backend | CV deterministic audit | Semantic audit | PDF |",
    "|---|---|---:|---|---|---|---|---|---|",
    ...results.map((r) => `| ${r.name} | ${r.execution_mode} | ${r.follow_up_count} | ${r.profile_complete ? "PASS" : "FAIL"} | ${r.expected_primary_in_top_3 ? "PASS" : "MISS"} | ${r.embedding_backend} | ${r.deterministic_cv_audit_passed ? "PASS" : "FAIL"} | ${r.semantic_cv_audit_status} | ${r.pdf_generated ? "PASS" : "FAIL"} |`),
    "",
    "## Agent evidence",
    "",
    ...results.map((r) => `- **${r.name}:** profile_tool observations=${r.profile_tool_observations.length}; job_retrieval_tool trace selection_source=${r.retrieval_tool_trace.selection_source}.${r.semantic_cv_audit_status === "NOT_VERIFIED" ? ` Semantic audit detail: ${r.semantic_cv_audit_errors?.[0] || r.semantic_cv_audit_warnings?.[0] || "not available"}` : ""}`),
  ].join("\n");
  fs.writeFileSync(path.join(RESULTS_DIR, "end_to_end_results.md"), md);

  const suppliedResults = results.filter((r) => ["student_profile_01", "student_profile_02", "student_profile_03", "student_profile_04", "student_profile_05"].includes(r.profile_id));
  const retrievalArtifact = {
    generated_at: output.generated_at,
    main_metric: "expected_primary_document_id appears anywhere in actual_top_3",
    profiles: suppliedResults.map((r) => ({
      profile_id: r.profile_id,
      name: r.name,
      retrieval_backend: r.embedding_backend,
      expected_primary_document_id: r.expected_primary_document_id,
      actual_top_3: r.actual_top_3,
      similarity_scores: r.similarity_scores,
      expected_primary_rank: r.expected_primary_rank,
      expected_primary_in_top_3: r.expected_primary_in_top_3,
      top_3_overlap: r.top_3_overlap,
    })),
    five_profile_hits: suppliedResults.filter((r) => r.expected_primary_in_top_3).length,
    five_profile_total: suppliedResults.length,
  };
  fs.writeFileSync(path.join(ROOT, "evaluation", "retrieval_results.json"), JSON.stringify(retrievalArtifact, null, 2));
  fs.writeFileSync(path.join(ROOT, "evaluation", "retrieval_results.md"), [
    "# Retrieval Evaluation Results",
    "",
    `Generated: ${output.generated_at}`,
    "",
    "Main metric: expected primary document ID appears anywhere in the actual top three.",
    "",
    "| Profile | Backend | Expected | Actual top 3 | Expected rank | Hit? |",
    "|---|---|---|---|---:|---|",
    ...retrievalArtifact.profiles.map((r) => `| ${r.name} | ${r.retrieval_backend} | ${r.expected_primary_document_id} | ${r.actual_top_3.join(", ")} | ${r.expected_primary_rank ?? "-"} | ${r.expected_primary_in_top_3 ? "PASS" : "MISS"} |`),
    "",
    `Expected-primary top-3 hits: **${retrievalArtifact.five_profile_hits}/${retrievalArtifact.five_profile_total}**.`,
  ].join("\n"));

  console.log(md);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
