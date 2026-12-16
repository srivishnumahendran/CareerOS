import test from "node:test";
import assert from "node:assert/strict";
import {
  createUserSession,
  clearAllSessions,
  addUserTurn,
  addEducationFact,
  addSkillFact,
  addExperienceFact,
  addProjectFact,
  setContactDetails,
  setJobGoal,
  markSectionConfirmedNone,
  confirmProfile,
  getConfirmedProfile,
} from "../src/services/profileService.ts";
import { getAllJobs } from "../src/services/jobService.ts";
import { analyzeJobForProfile } from "../src/services/jobAnalysisService.ts";
import {
  generateGroundedCV,
  validateCVGrounding,
  auditCVFactuality,
  repairCVWithGroundedFacts,
} from "../src/services/cvGenerationService.ts";
import { buildCVPdfDocument } from "../src/services/pdfExportService.ts";

test("Job Analysis: Matched skills link to confirmed fact_ids and missing requirements link to job substrings", async () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  const turn = addUserTurn(userId, "introduction", "Intro");

  setContactDetails(userId, [turn.turn_id], { name: "Bob", email: "bob@example.com" });
  setJobGoal(userId, [turn.turn_id], { primary_goal: "AI Engineer" });
  addEducationFact(userId, [turn.turn_id], {
    qualification: "BSc Computer Science",
    institution: "University of Tech",
  });
  const skillFact = addSkillFact(userId, [turn.turn_id], "Python");
  markSectionConfirmedNone(userId, "experience", turn.turn_id);
  markSectionConfirmedNone(userId, "projects", turn.turn_id);
  markSectionConfirmedNone(userId, "achievements", turn.turn_id);

  const confirmed = confirmProfile(userId);
  const jobs = getAllJobs();
  const targetJob = jobs[0];

  const analysis = await analyzeJobForProfile(confirmed, targetJob);

  assert.equal(analysis.document_id, targetJob.document_id);
  assert.ok(analysis.matched_skills.length >= 0);
  assert.ok(analysis.missing_requirements.length >= 0);

  // Every matched skill must trace to valid fact_ids
  for (const m of analysis.matched_skills) {
    for (const id of m.source_fact_ids) {
      assert.ok(
        id === confirmed.contact_details.fact_id ||
          id === confirmed.job_goal.fact_id ||
          id === confirmed.education.items[0]?.fact_id ||
          id === confirmed.skills.items[0]?.fact_id,
        `Matched skill source_fact_id "${id}" must exist in candidate profile`
      );
    }
    assert.ok(
      targetJob.description.includes(m.job_excerpt),
      "Matched skill job_excerpt must be a substring of job description"
    );
  }

  // Every missing requirement must trace to job description
  for (const miss of analysis.missing_requirements) {
    assert.ok(
      targetJob.description.includes(miss.job_excerpt),
      "Missing requirement job_excerpt must be a substring of job description"
    );
  }
});

test("CV Generation: Generates strictly grounded CV document with traceable fact_ids", () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  const turn = addUserTurn(userId, "introduction", "Intro");

  setContactDetails(userId, [turn.turn_id], {
    name: "Charlie",
    email: "charlie@example.com",
    phone: "123456789",
  });
  setJobGoal(userId, [turn.turn_id], { primary_goal: "AI Engineer" });
  addEducationFact(userId, [turn.turn_id], {
    qualification: "Bachelor of Science",
    institution: "State University",
  });
  addSkillFact(userId, [turn.turn_id], "Python");
  addSkillFact(userId, [turn.turn_id], "PyTorch");
  addExperienceFact(userId, [turn.turn_id], {
    role: "Research Assistant",
    organisation: "AI Institute",
    description: "Built deep learning pipelines for data processing.",
  });
  markSectionConfirmedNone(userId, "projects", turn.turn_id);
  markSectionConfirmedNone(userId, "achievements", turn.turn_id);

  const confirmed = confirmProfile(userId);
  const jobs = getAllJobs();
  const job = jobs[0];

  const cv = generateGroundedCV(confirmed, job);

  // Assert basic fields
  assert.equal(cv.contact.name, "Charlie");
  assert.equal(cv.contact.email, "charlie@example.com");
  assert.equal(cv.education.length, 1);
  assert.equal(cv.skills.length, 2);
  assert.equal(cv.experience.length, 1);

  // Sections confirmed_none must be empty
  assert.equal(cv.projects.length, 0);
  assert.equal(cv.achievements.length, 0);

  // Self-validation must pass
  const validation = validateCVGrounding(cv, confirmed);
  assert.equal(validation.valid, true);
  assert.equal(validation.errors.length, 0);

  // Injecting an unconfirmed fact_id must fail validation
  const corruptedCV = JSON.parse(JSON.stringify(cv));
  corruptedCV.skills.push({
    name: "Hallucinated Skill",
    fact_id: "fake-fact-999",
  });
  const corruptedValidation = validateCVGrounding(corruptedCV, confirmed);
  assert.equal(corruptedValidation.valid, false);
  assert.ok(corruptedValidation.errors[0].includes("fake-fact-999"));
});

test("Profile Reuse: Tailoring CV for a second job leaves underlying confirmed profile facts and hash unchanged", () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  const turn = addUserTurn(userId, "introduction", "Intro");

  setContactDetails(userId, [turn.turn_id], { name: "Dana", email: "dana@example.com" });
  setJobGoal(userId, [turn.turn_id], { primary_goal: "Machine Learning Engineer" });
  addEducationFact(userId, [turn.turn_id], {
    qualification: "BSc Computing",
    institution: "Tech College",
  });
  addSkillFact(userId, [turn.turn_id], "Python");
  addSkillFact(userId, [turn.turn_id], "Computer Vision");
  markSectionConfirmedNone(userId, "experience", turn.turn_id);
  markSectionConfirmedNone(userId, "projects", turn.turn_id);
  markSectionConfirmedNone(userId, "achievements", turn.turn_id);

  const confirmed = confirmProfile(userId);
  const originalHash = confirmed.profile_hash;

  const jobs = getAllJobs();
  const job1 = jobs[0];
  const job2 = jobs[1];

  // Generate first CV
  const cv1 = generateGroundedCV(confirmed, job1);
  assert.equal(cv1.job_document_id, job1.document_id);

  // Generate second CV for another job
  const cv2 = generateGroundedCV(confirmed, job2);
  assert.equal(cv2.job_document_id, job2.document_id);

  // Profile must be completely unchanged
  const recheck = getConfirmedProfile(userId)!;
  assert.equal(recheck.profile_hash, originalHash);
  assert.equal(recheck.skills.items.length, 2);
  assert.equal(recheck.skills.items[0].name, "Python");
  assert.equal(recheck.skills.items[1].name, "Computer Vision");
});

test("PDF Export: Generates professional PDF and supports optional provenance appendix", () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  const turn = addUserTurn(userId, "introduction", "Intro");

  setContactDetails(userId, [turn.turn_id], { name: "Eva", email: "eva@example.com", phone: "null", location: "unknown" });
  setJobGoal(userId, [turn.turn_id], { primary_goal: "Software Engineer" });
  addEducationFact(userId, [turn.turn_id], {
    qualification: "BSc Software Engineering",
    institution: "Uni",
  });
  addSkillFact(userId, [turn.turn_id], "TypeScript");
  markSectionConfirmedNone(userId, "experience", turn.turn_id);
  markSectionConfirmedNone(userId, "projects", turn.turn_id);
  markSectionConfirmedNone(userId, "achievements", turn.turn_id);

  const confirmed = confirmProfile(userId);
  const job = getAllJobs()[0];
  const cv = generateGroundedCV(confirmed, job);
  assert.equal(cv.contact.phone, undefined, "placeholder phone value must be omitted");
  assert.equal(cv.contact.location, undefined, "placeholder location value must be omitted");

  // Default PDF export: candidate-facing, no raw Fact IDs or appendix
  const pdfDoc = buildCVPdfDocument(cv);
  assert.ok(pdfDoc);
  const output = pdfDoc.output("arraybuffer");
  assert.ok(output.byteLength > 1000, "PDF must have non-trivial size");

  // Optional appendix PDF export
  const pdfWithAppendix = buildCVPdfDocument(cv, { includeProvenanceAppendix: true });
  assert.ok(pdfWithAppendix);
  const outputWithAppendix = pdfWithAppendix.output("arraybuffer");
  assert.ok(outputWithAppendix.byteLength > output.byteLength, "PDF with appendix must be larger");
});

test("Factuality Audit: Rigorously verifies confirmed claims and catches hallucinated facts", () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  const turn = addUserTurn(userId, "introduction", "Intro");

  setContactDetails(userId, [turn.turn_id], { name: "Frank", email: "frank@example.com" });
  setJobGoal(userId, [turn.turn_id], { primary_goal: "Data Scientist" });
  addEducationFact(userId, [turn.turn_id], {
    qualification: "MSc Data Science",
    institution: "Imperial",
  });
  addSkillFact(userId, [turn.turn_id], "Python");
  addSkillFact(userId, [turn.turn_id], "SQL");
  addExperienceFact(userId, [turn.turn_id], {
    role: "Data Analyst",
    organisation: "FinTech Ltd",
    description: "Designed predictive churn models.",
  });
  markSectionConfirmedNone(userId, "projects", turn.turn_id);
  markSectionConfirmedNone(userId, "achievements", turn.turn_id);

  const confirmed = confirmProfile(userId);
  const job = getAllJobs()[0];
  const cv = generateGroundedCV(confirmed, job);

  // 1. Audit on valid grounded CV
  const audit = auditCVFactuality(cv, confirmed);
  assert.equal(audit.valid, true);
  assert.equal(audit.ungrounded_claims, 0);
  assert.ok(audit.grounded_claims > 0);
  assert.equal(audit.errors.length, 0);

  // 2. Corrupt CV by injecting an ungrounded skill and ungrounded project
  const corruptedCV = JSON.parse(JSON.stringify(cv));
  corruptedCV.skills.push({
    name: "Hallucinated Rust Skill",
    fact_id: "fake-fact-rust-001",
    is_matched: true,
  });
  corruptedCV.projects.push({
    title: "Fake AI Project",
    description: "Invented system with zero proof",
    fact_id: "fake-fact-proj-999",
  });

  const corruptedAudit = auditCVFactuality(corruptedCV, confirmed);
  assert.equal(corruptedAudit.valid, false);
  assert.equal(corruptedAudit.ungrounded_claims, 2);
  assert.ok(corruptedAudit.errors.some((e: string) => e.includes("fake-fact-rust-001")));
  assert.ok(corruptedAudit.errors.some((e: string) => e.includes("fake-fact-proj-999")));

  // 3. Test Repair with Grounded Facts
  const repaired = repairCVWithGroundedFacts(corruptedCV, confirmed, job);
  const repairedAudit = auditCVFactuality(repaired, confirmed);
  assert.equal(repairedAudit.valid, true);
  assert.equal(repairedAudit.ungrounded_claims, 0);
  assert.equal(repaired.projects.length, 0, "Corrupted project must be stripped");
  assert.equal(repaired.skills.some((s) => s.name === "Hallucinated Rust Skill"), false);
});

test("Factuality Audit: valid fact IDs cannot launder unsupported AWS, years, or metrics", () => {
  clearAllSessions();
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "I am Pat, studying computing, and I know Python.");
  setContactDetails(session.user_id, [turn.turn_id], { name: "Pat", email: "pat@example.com" });
  setJobGoal(session.user_id, [turn.turn_id], { primary_goal: "Machine Learning Engineer" });
  addEducationFact(session.user_id, [turn.turn_id], { qualification: "Bachelor of Computing", institution: "Example University", details: "Currently studying" });
  const python = addSkillFact(session.user_id, [turn.turn_id], "Python");
  markSectionConfirmedNone(session.user_id, "experience", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "projects", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "achievements", turn.turn_id);
  const confirmed = confirmProfile(session.user_id);
  const cv = generateGroundedCV(confirmed, getAllJobs()[0]);

  for (const falseClaim of [
    "AWS Certified machine learning professional.",
    "Machine learning professional with five years of industry experience.",
    "Built a model with 95% accuracy.",
  ]) {
    const edited = JSON.parse(JSON.stringify(cv));
    edited.summary = falseClaim;
    edited.summary_fact_ids = [python.fact_id];
    const audit = auditCVFactuality(edited, confirmed);
    assert.equal(audit.valid, false, `Must reject unsupported claim: ${falseClaim}`);
  }
});

test("CV Generation: studying candidate is never converted to graduate status", () => {
  clearAllSessions();
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "I am currently studying a Bachelor of Computing.");
  setContactDetails(session.user_id, [turn.turn_id], { name: "Student", email: "student@example.com" });
  setJobGoal(session.user_id, [turn.turn_id], { primary_goal: "Graduate Software Engineer" });
  addEducationFact(session.user_id, [turn.turn_id], { qualification: "Bachelor of Computing", institution: "Example University", details: "Currently studying; expected graduation 2026" });
  addSkillFact(session.user_id, [turn.turn_id], "Python");
  markSectionConfirmedNone(session.user_id, "experience", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "projects", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "achievements", turn.turn_id);
  const confirmed = confirmProfile(session.user_id);
  const cv = generateGroundedCV(confirmed, getAllJobs()[0]);
  assert.equal(/\bgraduate(?:d)?\b/i.test(cv.summary.replace(/graduate software engineer/ig, "")), false);
  assert.ok(cv.education[0].details?.toLowerCase().includes("currently studying"));
});

test("CV metadata: profile hash is stable across target jobs and section order is explicit", () => {
  clearAllSessions();
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "Profile evidence");
  setContactDetails(session.user_id, [turn.turn_id], { name: "Reuse", email: "reuse@example.com" });
  setJobGoal(session.user_id, [turn.turn_id], { primary_goal: "AI Engineer" });
  addEducationFact(session.user_id, [turn.turn_id], { qualification: "BSc Computing", institution: "Example University" });
  addSkillFact(session.user_id, [turn.turn_id], "Python");
  addProjectFact(session.user_id, [turn.turn_id], { title: "Retrieval Assistant", description: "Built a retrieval assistant using Python.", technologies: ["Python"] });
  markSectionConfirmedNone(session.user_id, "experience", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "achievements", turn.turn_id);
  const confirmed = confirmProfile(session.user_id);
  const jobs = getAllJobs();
  const cv1 = generateGroundedCV(confirmed, jobs[0]);
  const cv2 = generateGroundedCV(confirmed, jobs[6]);
  assert.equal(cv1.profile_hash, confirmed.profile_hash);
  assert.equal(cv2.profile_hash, confirmed.profile_hash);
  assert.ok(cv1.generated_at.length > 0 && cv2.generated_at.length > 0);
  assert.ok(cv1.section_order.includes("summary"));
  assert.ok(cv2.section_order.includes("summary"));
  assert.equal(getConfirmedProfile(session.user_id)?.profile_hash, confirmed.profile_hash);
});
