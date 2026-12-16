import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  cosineSimilarity,
  generateDeterministicVector,
  computeJobsTextHash,
} from "../src/services/embeddingService.ts";
import {
  buildCandidateQueryText,
  extractSupportingExcerpt,
  retrieveTopJobsForProfile,
} from "../src/services/retrievalService.ts";
import { getAllJobs } from "../src/services/jobService.ts";
import {
  createUserSession,
  clearAllSessions,
  addUserTurn,
  addEducationFact,
  addSkillFact,
  addProjectFact,
  addExperienceFact,
  setContactDetails,
  setJobGoal,
  markSectionConfirmedNone,
  confirmProfile,
} from "../src/services/profileService.ts";
import { jobRetrievalTool } from "../src/agent-tools/jobRetrievalTool.ts";

test("RAG: Cosine similarity computes mathematical results accurately", () => {
  const v1 = [1, 0, 0];
  const v2 = [1, 0, 0];
  const v3 = [0, 1, 0];
  const v4 = [-1, 0, 0];

  assert.equal(Number(cosineSimilarity(v1, v2).toFixed(4)), 1);
  assert.equal(Number(cosineSimilarity(v1, v3).toFixed(4)), 0);
  assert.equal(Number(cosineSimilarity(v1, v4).toFixed(4)), -1);
  assert.equal(cosineSimilarity([], []), 0);
});

test("RAG: buildCandidateQueryText uses only confirmed user facts without hallucinating external keywords", () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  const turn = addUserTurn(userId, "introduction", "Intro");

  setContactDetails(userId, [turn.turn_id], { name: "Alice", email: "alice@test.com" });
  setJobGoal(userId, [turn.turn_id], { primary_goal: "Machine Learning Engineer" });
  addEducationFact(userId, [turn.turn_id], {
    qualification: "BSc Computer Science",
    institution: "Tech University",
  });
  addSkillFact(userId, [turn.turn_id], "Python");
  addSkillFact(userId, [turn.turn_id], "PyTorch");
  addProjectFact(userId, [turn.turn_id], {
    title: "Movie Recommender",
    description: "Built collaborative filtering engine",
    technologies: ["Python", "Pandas"],
  });
  markSectionConfirmedNone(userId, "experience", turn.turn_id);
  markSectionConfirmedNone(userId, "achievements", turn.turn_id);

  const confirmed = confirmProfile(userId);
  const queryText = buildCandidateQueryText(confirmed);

  assert.ok(queryText.includes("Machine Learning Engineer"));
  assert.ok(queryText.includes("BSc Computer Science at Tech University"));
  assert.ok(queryText.includes("Python, PyTorch"));
  assert.ok(queryText.includes("Movie Recommender"));
  // Assert no ungrounded keywords appear
  assert.equal(queryText.includes("Docker"), false);
  assert.equal(queryText.includes("Kubernetes"), false);
});

test("RAG: extractSupportingExcerpt programmatically asserts exact substring of job description", () => {
  const jobs = getAllJobs();
  const sampleJob = jobs[0];
  const queryText = "AI Engineer machine learning models and pipelines";

  const excerpt = extractSupportingExcerpt(sampleJob, queryText);
  assert.ok(excerpt.length >= 10);
  assert.ok(
    sampleJob.description.includes(excerpt),
    "supporting_excerpt must be an exact substring of the job description"
  );
});

test("RAG: retrieveTopJobsForProfile returns top-3 unique jobs with ranks, similarity scores, and verified excerpts", async () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  const turn = addUserTurn(userId, "introduction", "Intro");

  setContactDetails(userId, [turn.turn_id], { name: "Maya", email: "maya@test.com" });
  setJobGoal(userId, [turn.turn_id], { primary_goal: "AI Engineer" });
  addEducationFact(userId, [turn.turn_id], {
    qualification: "MSc Artificial Intelligence",
    institution: "University",
  });
  addSkillFact(userId, [turn.turn_id], "Python");
  addSkillFact(userId, [turn.turn_id], "RAG");
  addSkillFact(userId, [turn.turn_id], "LangChain");
  addProjectFact(userId, [turn.turn_id], {
    title: "Agentic RAG Assistant",
    description: "Built multi-agent RAG workflow with vector embeddings",
    technologies: ["Python", "FastAPI"],
  });
  markSectionConfirmedNone(userId, "experience", turn.turn_id);
  markSectionConfirmedNone(userId, "achievements", turn.turn_id);

  const confirmed = confirmProfile(userId);
  const retrieval = await retrieveTopJobsForProfile(confirmed);

  assert.equal(retrieval.retrieved_jobs.length, 3);
  assert.equal(retrieval.total_jobs_evaluated, 9);

  const ranks = retrieval.retrieved_jobs.map((j) => j.rank);
  assert.deepEqual(ranks, [1, 2, 3]);

  // Verify unique document_ids
  const docIds = new Set(retrieval.retrieved_jobs.map((j) => j.document_id));
  assert.equal(docIds.size, 3);

  // Verify every supporting excerpt is an exact substring of that job
  const allJobs = getAllJobs();
  for (const item of retrieval.retrieved_jobs) {
    const original = allJobs.find((j) => j.document_id === item.document_id);
    assert.ok(original, `Job ${item.document_id} must exist in dataset`);
    assert.ok(
      original.description.includes(item.supporting_excerpt),
      `Job ${item.document_id} excerpt must be an exact substring`
    );
    assert.ok(item.similarity_score >= -1 && item.similarity_score <= 1);
  }
});

test("RAG: job_retrieval_tool strictly rejects retrieval if candidate profile is not confirmed", async () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;

  const result = await jobRetrievalTool.execute({ userId });
  assert.equal(result.success, false);
  assert.ok(
    result.error?.includes("Candidate profile is not confirmed"),
    "Must enforce confirmed profile before retrieval"
  );
});

test("RAG: predictions.json matches pre-registered top-3 job predictions for evaluation student profiles", () => {
  const predFilePath = path.resolve(process.cwd(), "evaluation/predictions.json");
  assert.ok(fs.existsSync(predFilePath), "evaluation/predictions.json must exist");

  const content = JSON.parse(fs.readFileSync(predFilePath, "utf-8"));
  assert.ok(content.profiles.length >= 5, "Must contain at least the 5 pre-registered student profiles");

  const maya = content.profiles.find((p: any) => p.student_name === "Maya Chen");
  assert.ok(maya);
  assert.ok(Array.isArray(maya.plausible_top_3));
  assert.ok(maya.plausible_top_3.includes("agentic_ai_engineer"));

  const liam = content.profiles.find((p: any) => p.student_name === "Liam Patel");
  assert.ok(liam);
  assert.ok(Array.isArray(liam.plausible_top_3));
  assert.ok(liam.plausible_top_3.includes("rag_agent_engineer"));
});

test("RAG: partial experience never creates Role/Organisation placeholder text", () => {
  clearAllSessions();
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "I work in IT support.");
  setContactDetails(session.user_id, [turn.turn_id], { name: "Partial", email: "partial@example.com" });
  setJobGoal(session.user_id, [turn.turn_id], { primary_goal: "Systems Developer" });
  addEducationFact(session.user_id, [turn.turn_id], { qualification: "BSc IT", institution: "Example University" });
  addSkillFact(session.user_id, [turn.turn_id], "Python");
  addExperienceFact(session.user_id, [turn.turn_id], { description: "I work in IT support." });
  markSectionConfirmedNone(session.user_id, "projects", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "achievements", turn.turn_id);
  const confirmed = confirmProfile(session.user_id);
  const query = buildCandidateQueryText(confirmed);
  assert.equal(/\bRole\b/.test(query), false);
  assert.equal(/\bOrganisation\b/.test(query), false);
  assert.ok(query.includes("I work in IT support."));
});
