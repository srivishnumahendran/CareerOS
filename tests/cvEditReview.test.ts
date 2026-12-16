import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  createUserSession,
  clearAllSessions,
  addUserTurn,
  addEducationFact,
  addSkillFact,
  addExperienceFact,
  setContactDetails,
  setJobGoal,
  markSectionConfirmedNone,
  confirmProfile,
} from "../src/services/profileService.ts";
import { getAllJobs } from "../src/services/jobService.ts";
import { generateGroundedCV, auditCVFactuality, toCvBulletText } from "../src/services/cvGenerationService.ts";
import { buildCVPdfDocument } from "../src/services/pdfExportService.ts";
import {
  applyAuditFindings,
  editKey,
  keepWording,
  pruneRemoved,
  recordEdit,
  summariseEdits,
} from "../src/services/cvEditReview.ts";

function confirmedFixture() {
  clearAllSessions();
  const { user_id: userId } = createUserSession();
  const turn = addUserTurn(userId, "introduction", "Synthetic intro");
  setContactDetails(userId, [turn.turn_id], { name: "Casey Example", email: "casey@example.com" });
  setJobGoal(userId, [turn.turn_id], { primary_goal: "graduate AI engineer" });
  addEducationFact(userId, [turn.turn_id], { qualification: "BSc Computing", institution: "Example University", details: "currently studying" });
  addSkillFact(userId, [turn.turn_id], "Python");
  addExperienceFact(userId, [turn.turn_id], {
    role: "customer service assistant",
    organisation: "Example Retail",
    description: "I handled customer enquiries.",
  });
  markSectionConfirmedNone(userId, "projects", turn.turn_id);
  markSectionConfirmedNone(userId, "achievements", turn.turn_id);
  const profile = confirmProfile(userId);
  return { profile, cv: generateGroundedCV(profile, getAllJobs()[0]) };
}

function pdfText(doc: ReturnType<typeof buildCVPdfDocument>): string {
  // jsPDF writes standard-font text as literal strings inside the uncompressed content stream.
  return Buffer.from(doc.output("arraybuffer")).toString("latin1");
}

test("Edit review: an unedited CV reports no edits and needs no acknowledgement", () => {
  const { profile, cv } = confirmedFixture();
  assert.equal(auditCVFactuality(cv, profile).valid, true);
  const summary = summariseEdits({});
  assert.equal(summary.unedited, true);
  assert.equal(summary.needsAcknowledgement, false);
});

test("Edit review: an edit is 'unchecked' until the deterministic audit has run, never verified", () => {
  const { cv } = confirmedFixture();
  const edits = recordEdit({}, editKey.summary(), cv.summary, `${cv.summary} Passionate learner.`);
  assert.equal(edits.summary.status, "unchecked");
  const summary = summariseEdits(edits);
  assert.equal(summary.unedited, false);
  assert.equal(summary.unchecked, 1);
});

test("Edit review: an unsupported manual claim is flagged by the existing audit and needs acknowledgement, but export still works", () => {
  const { profile, cv } = confirmedFixture();
  const edited = structuredClone(cv);
  edited.summary = `${cv.summary} Led a team of 50 engineers at Google.`;
  const audit = auditCVFactuality(edited, profile);
  assert.equal(audit.valid, false);

  let edits = recordEdit({}, editKey.summary(), cv.summary, edited.summary);
  edits = applyAuditFindings(edits, audit.findings);
  assert.equal(edits.summary.status, "unsupported");
  assert.match(edits.summary.reason || "", /unsupported/i);
  assert.equal(summariseEdits(edits).needsAcknowledgement, true);

  // Keeping the wording is explicit and resolves the acknowledgement; it does not touch the profile.
  edits = keepWording(edits, "summary");
  assert.equal(edits.summary.status, "kept_by_candidate");
  assert.equal(summariseEdits(edits).needsAcknowledgement, false);

  // Export is not blocked, and no validation labels or provenance reach the PDF.
  const text = pdfText(buildCVPdfDocument(edited, { includeProvenanceAppendix: false }));
  assert.match(text, /Google/);
  for (const forbidden of ["not supported", "unsupported", "not checked", "Your wording", profile.profile_hash, "fact_"]) {
    assert.equal(text.includes(forbidden), false, `PDF must not contain "${forbidden}"`);
  }
});

test("Edit review: a truthful rewording of a confirmed fact is reported as 'no issues found'", () => {
  const { profile, cv } = confirmedFixture();
  const edited = structuredClone(cv);
  const factId = edited.experience[0].fact_id;
  const original = edited.experience[0].bullets[0].text;
  edited.experience[0].bullets[0].text = "Handled customer enquiries";
  const audit = auditCVFactuality(edited, profile);
  let edits = recordEdit({}, editKey.bullet(factId, 0), original, edited.experience[0].bullets[0].text);
  edits = applyAuditFindings(edits, audit.findings);
  assert.equal(edits[editKey.bullet(factId, 0)].status, "no_issues_found");
  assert.equal(summariseEdits(edits).needsAcknowledgement, false);
});

test("Edit review: reverting text to the original clears the edit; removed items are pruned", () => {
  const { cv } = confirmedFixture();
  let edits = recordEdit({}, "summary", cv.summary, "Changed");
  edits = recordEdit(edits, "summary", "Changed", cv.summary);
  assert.equal(edits.summary, undefined);

  const factId = cv.experience[0].fact_id;
  edits = recordEdit({}, editKey.bullet(factId, 0), "a", "b");
  const withoutExperience = { ...cv, experience: [] };
  assert.deepEqual(pruneRemoved(edits, withoutExperience), {});
});

test("Edit review: a kept edit becomes unchecked again if the candidate changes it", () => {
  let edits = recordEdit({}, "summary", "orig", "claim one");
  edits = applyAuditFindings(edits, [{ section: "Professional Summary", claim_text: "claim one", source_fact_ids: [], status: "ungrounded", reason: "x" }]);
  edits = keepWording(edits, "summary");
  edits = recordEdit(edits, "summary", "claim one", "claim two");
  assert.equal(edits.summary.status, "unchecked");
  assert.equal(edits.summary.original, "orig");
});

test("Wording tidy: first-person bullets become CV form without changing other words, and still pass the audit", () => {
  assert.equal(toCvBulletText("I built internal dashboards with React."), "Built internal dashboards with React.");
  assert.equal(toCvBulletText("handle customer enquiries"), "Handle customer enquiries");
  assert.equal(toCvBulletText("I'm a tutor"), "I'm a tutor");
  const { profile, cv } = confirmedFixture();
  assert.equal(cv.experience[0].bullets[0].text, "Handled customer enquiries.");
  assert.equal(auditCVFactuality(cv, profile).valid, true);
  // The headline and role are capitalised for display only; the CV facts are unchanged.
  assert.equal(cv.target_role, "graduate AI engineer");
  const text = pdfText(buildCVPdfDocument(cv, { includeProvenanceAppendix: false }));
  assert.match(text, /Graduate AI engineer/);
  assert.match(text, /Customer service assistant/);
});

test("Edit review: the editor uses only the deterministic audit (no paid AI call) and never blocks export", () => {
  const server = fs.readFileSync(path.join(process.cwd(), "src/server/index.ts"), "utf-8");
  const editor = fs.readFileSync(path.join(process.cwd(), "src/components/CVTailorScreen.tsx"), "utf-8");
  assert.match(server, /deterministicOnly === true\s*\?\s*auditCVFactuality\(/);
  assert.match(editor, /deterministicOnly: true/);
  assert.match(editor, /Keep my wording and export/);
  assert.equal(/verified/i.test(editor.replace(/not a verification/gi, "")), false, "editor must not label CV content as verified");
});

test("Summary does not produce 'Completed interned as ...' when the experience type is a verb", () => {
  for (const [type, dates, expected] of [
    ["interned", "Summer 2025", /Experience includes Junior backend developer at LedgerLeaf\.|Experience includes junior backend developer at LedgerLeaf\./],
    ["internship", "Summer 2025", /Completed Summer 2025 internship as junior backend developer at LedgerLeaf\./],
    [undefined, "2024", /Completed 2024 as junior backend developer at LedgerLeaf\./],
  ] as const) {
    clearAllSessions();
    const { user_id: userId } = createUserSession();
    const turn = addUserTurn(userId, "introduction", "Synthetic intro");
    setContactDetails(userId, [turn.turn_id], { name: "Casey Example", email: "casey@example.com" });
    setJobGoal(userId, [turn.turn_id], { primary_goal: "graduate AI engineer" });
    addEducationFact(userId, [turn.turn_id], { qualification: "BSc Computing", institution: "Example University", details: "currently studying" });
    addSkillFact(userId, [turn.turn_id], "Python");
    addExperienceFact(userId, [turn.turn_id], { role: "junior backend developer", organisation: "LedgerLeaf", type, dates, description: "I built REST endpoints in Python." } as any);
    markSectionConfirmedNone(userId, "projects", turn.turn_id);
    markSectionConfirmedNone(userId, "achievements", turn.turn_id);
    const cv = generateGroundedCV(confirmProfile(userId), getAllJobs()[0]);
    assert.doesNotMatch(cv.summary, /Completed interned/);
    assert.match(cv.summary, expected);
  }
});
