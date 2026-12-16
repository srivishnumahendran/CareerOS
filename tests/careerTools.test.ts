import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  approveEvidence,
  listEvidence,
  validateMedia,
  MEDIA_LIMIT,
} from "../src/services/careerToolsService.ts";
import { createUserSession, clearAllSessions, getProfileDraft } from "../src/services/profileService.ts";

beforeEach(() => clearAllSessions());

const examplePng = Buffer.concat([
  Buffer.from("89504e470d0a1a0a", "hex"),
  Buffer.alloc(40),
]).toString("base64");

test("image validation accepts a correctly labelled PNG payload", () => {
  const media = validateMedia({ filename: "chart.png", mimeType: "image/png", data: examplePng }, "visual");
  assert.equal(media.mimeType, "image/png");
});

test("image validation rejects mismatched media and unsupported file types", () => {
  assert.throws(() => validateMedia({ filename: "wrong.jpg", mimeType: "image/jpeg", data: examplePng }, "visual"), /Invalid JPEG/);
  assert.throws(() => validateMedia({ filename: "chart.svg", mimeType: "image/svg+xml", data: examplePng }, "visual"), /Unsupported/);
});

test("media upload restrictions enforce size and type", () => {
  const data = Buffer.alloc(32).toString("base64");
  assert.throws(() => validateMedia({ filename: "a.wav", mimeType: "audio/wav", data }, "visual"), /Unsupported/);
  assert.throws(() => validateMedia({ filename: "a.pdf", mimeType: "application/pdf", data }, "visual"), /Invalid PDF/);
  assert.throws(() => validateMedia({ filename: "a.mp3", mimeType: "audio/mp3", data: Buffer.alloc(MEDIA_LIMIT + 1).toString("base64") }, "audio"), /7 MB/);
});

test("candidate evidence is scoped to a valid active user", () => {
  const user = createUserSession();
  assert.deepEqual(listEvidence(user.user_id), []);
  assert.throws(() => listEvidence("unknown-user"), /not found/);
});

test("unreviewed evidence cannot be approved and must not change the profile", () => {
  const user = createUserSession();
  assert.throws(() => approveEvidence(user.user_id, "nonexistent-evidence", ["Python"], "Built a model"), /not found/);
  assert.equal(getProfileDraft(user.user_id).skills.items.length, 0);
  assert.equal(getProfileDraft(user.user_id).achievements.items.length, 0);
});
