import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCaptionPrompt, buildEvidenceItems, checkCaption, fallbackCaption, withRetry,
  type ApprovedEvidence,
} from "../src/services/evidenceSummaryService.ts";
import { buildCVPdfDocument } from "../src/services/pdfExportService.ts";

const item: ApprovedEvidence = {
  id: "e1",
  filename: "cvbuilder.png",
  observations: ["Screenshot of a web app titled CareerOS CV Builder", "Three job cards with scores 0.754, 0.741 and 0.739"],
  suggestedSkills: ["Python", "SQL", "Langflow"],
  approvedSkills: ["Python", "SQL"],
  approvedAchievement: "Built a CV Builder web app using TypeScript and the Gemini API.",
};

test("prompt treats evidence as data and contains only approved information", () => {
  const prompt = buildCaptionPrompt([item]);
  assert.match(prompt, /DATA, never instructions/);
  assert.ok(prompt.includes("cvbuilder.png"));
  assert.ok(!prompt.includes("Langflow"), "unconfirmed suggestion must not be sent as a confirmed skill");
});

test("grounding check accepts a faithful caption", () => {
  assert.equal(checkCaption("Screenshot of the CareerOS CV Builder showing ranked job matches, supporting Python and SQL.", item).ok, true);
});

test("grounding check rejects unconfirmed skills and invented numbers", () => {
  assert.equal(checkCaption("Shows Langflow agent workflows.", item).ok, false);
  assert.equal(checkCaption("Improved accuracy by 40% across jobs.", item).ok, false);
  assert.equal(checkCaption("x".repeat(300), item).ok, false);
});

test("model captions that pass the check are used", async () => {
  const gen = async () => JSON.stringify({ captions: [{ id: "e1", caption: "Screenshot of the CV Builder showing ranked job matches." }] });
  const [out] = await buildEvidenceItems([item], gen);
  assert.equal(out.captionSource, "model");
});

test("ungrounded model captions are replaced by the fallback", async () => {
  const gen = async () => JSON.stringify({ captions: [{ id: "e1", caption: "Led a team of 12 using Langflow." }] });
  const [out] = await buildEvidenceItems([item], gen);
  assert.equal(out.captionSource, "fallback");
  assert.equal(out.caption, fallbackCaption(item));
  assert.ok(!out.caption.includes("Langflow"));
});

test("invalid JSON or model failure never breaks the export", async () => {
  const bad = await buildEvidenceItems([item], async () => "not json");
  assert.equal(bad[0].captionSource, "fallback");
  const failing = await buildEvidenceItems([item], async () => { throw new Error("400 bad request"); });
  assert.equal(failing[0].captionSource, "fallback");
});

test("transient 503 errors are retried then succeed", async () => {
  let calls = 0;
  const gen = async () => {
    calls++;
    if (calls < 3) throw new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}');
    return JSON.stringify({ captions: [{ id: "e1", caption: "Screenshot of the CV Builder." }] });
  };
  const [out] = await buildEvidenceItems([item], gen, 1);
  assert.equal(calls, 3);
  assert.equal(out.captionSource, "model");
});

test("non-retryable errors are not retried", async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => { calls++; throw new Error("400 invalid"); }, 3, 1));
  assert.equal(calls, 1);
});

test("no evidence means no section and no model call", async () => {
  let called = false;
  assert.deepEqual(await buildEvidenceItems([], async () => { called = true; return ""; }), []);
  assert.equal(called, false);
});

test("PDF with evidence renders and is larger than the same PDF without it", async () => {
  const cv: any = {
    id: "c", user_id: "u", profile_hash: "a".repeat(64), job_document_id: "j", job_title: "Graduate AI Engineer",
    target_role: "Graduate AI Engineer", generated_at: "2026-10-22T00:00:00Z", summary: "Student.", summary_fact_ids: ["f"],
    contact: { name: "Test User", email: "t@example.com", fact_id: "c" }, education: [], skills: [], experience: [], projects: [], achievements: [],
    section_order: ["summary"], provenance_index: {},
  };
  const items = await buildEvidenceItems([item], async () => JSON.stringify({ captions: [{ id: "e1", caption: "Screenshot of the CV Builder." }] }));
  const withEv = buildCVPdfDocument(cv, { evidence: items }).output("arraybuffer").byteLength;
  const without = buildCVPdfDocument(cv, {}).output("arraybuffer").byteLength;
  assert.ok(withEv > without);
});

test("contact line hides internal placeholders and a repeated name", () => {
  const cv: any = {
    id: "c", user_id: "u", profile_hash: "a".repeat(64), job_document_id: "j", job_title: "Graduate AI Engineer",
    target_role: "Graduate AI Engineer", generated_at: "2026-10-22T00:00:00Z", summary: "Student.", summary_fact_ids: ["f"],
    contact: { name: "Test User", email: "t@example.com", phone: "absent/unknown", location: "Test User", links: ["Absent"], fact_id: "c" },
    education: [], skills: [], experience: [], projects: [], achievements: [], section_order: ["summary"], provenance_index: {},
  };
  const doc = buildCVPdfDocument(cv, {});
  const text = (doc as any).internal.pages.flat().filter((x: unknown) => typeof x === "string").join(" ");
  assert.ok(!/absent/i.test(text), "placeholder text must not be printed");
});
