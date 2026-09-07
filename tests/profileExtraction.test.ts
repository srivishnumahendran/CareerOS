import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  PROFILE_EXTRACTION_SYSTEM_INSTRUCTION,
} from "../src/prompts/profileExtractionPrompt.ts";
import {
  ProposedProfileExtractionSchema,
} from "../src/types/extraction.ts";
import {
  extractProfileFacts,
  processIntroductionExtraction,
} from "../src/services/profileExtractionService.ts";
import {
  createUserSession,
  getUserSession,
  addUserTurn,
  clearAllSessions,
  acceptInitialProfileReview,
  removeFact,
  updateFact,
  markSectionConfirmedNone,
  calculateProfileCompleteness,
} from "../src/services/profileService.ts";

beforeEach(() => {
  clearAllSessions();
});

test("A. the extraction prompt contains explicit evidence-only restrictions", () => {
  assert.ok(
    PROFILE_EXTRACTION_SYSTEM_INSTRUCTION.includes("conservative profile fact extractor"),
    "System instruction must define conservative role"
  );
  assert.ok(
    PROFILE_EXTRACTION_SYSTEM_INSTRUCTION.includes("Never infer facts from context"),
    "Must explicitly forbid inferring facts"
  );
  assert.ok(
    PROFILE_EXTRACTION_SYSTEM_INSTRUCTION.includes("Never invent missing information"),
    "Must explicitly forbid inventing info"
  );
  assert.ok(
    PROFILE_EXTRACTION_SYSTEM_INSTRUCTION.includes("Never use facts from data/student_profiles.jsonl"),
    "Must forbid using student_profiles.jsonl"
  );
  assert.ok(
    PROFILE_EXTRACTION_SYSTEM_INSTRUCTION.includes("Do not treat silence as confirmed absence"),
    "Must forbid treating silence as absence"
  );
});

test("B. system instruction and user introduction are passed as separate roles/inputs", async () => {
  let capturedArgs: any = null;
  const mockClient = {
    models: {
      generateContent: async (args: any) => {
        capturedArgs = args;
        return {
          text: JSON.stringify({
            skills: [{ name: "Python" }],
          }),
        };
      },
    },
  };

  const rawIntro = "Hi, I know Python programming.";
  await extractProfileFacts(rawIntro, { client: mockClient });

  assert.ok(capturedArgs, "generateContent must have been called");
  assert.equal(capturedArgs.contents, rawIntro, "contents must receive raw user intro separately");
  assert.equal(
    capturedArgs.config.systemInstruction,
    PROFILE_EXTRACTION_SYSTEM_INSTRUCTION,
    "systemInstruction must be passed in config separately"
  );
  assert.ok(
    !capturedArgs.config.systemInstruction.includes(rawIntro),
    "user introduction must NOT be concatenated into the systemInstruction string"
  );
});

test("C. model output cannot supply user_id, turn_id or fact_id through the accepted extraction schema", () => {
  // Attempt to inject user_id, turn_id, fact_id
  const payloadWithIds = {
    user_id: "attacker_user_123",
    turn_id: "attacker_turn_456",
    fact_id: "attacker_fact_789",
    skills: [
      {
        name: "Python",
        fact_id: "attacker_nested_fact_000",
      },
    ],
  };

  const result = ProposedProfileExtractionSchema.safeParse(payloadWithIds);
  assert.equal(result.success, false, "Schema must reject disallowed identity and provenance keys");
});

test("D. malformed Gemini JSON/structured output is rejected", async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: "NOT_VALID_JSON{name: invalid",
      }),
    },
  };

  await assert.rejects(
    async () => {
      await extractProfileFacts("Some intro", { client: mockClient });
    },
    /Failed to parse Gemini extraction response as JSON/,
    "Must reject malformed JSON string"
  );
});

test("E. introduction is stored as a UserTurn before extracted facts are applied", async () => {
  let turnCountAtExtractionTime = -1;

  const mockClient = {
    models: {
      generateContent: async () => {
        // Inspect sessionStore at generation time
        const session = getUserSession(sessionUser);
        turnCountAtExtractionTime = session?.turns.length ?? -1;
        return {
          text: JSON.stringify({
            skills: [{ name: "TypeScript" }],
          }),
        };
      },
    },
  };

  const session = createUserSession();
  const sessionUser = session.user_id;

  const result = await processIntroductionExtraction(
    "Hello I know TypeScript.",
    sessionUser,
    { client: mockClient }
  );

  assert.equal(
    turnCountAtExtractionTime,
    1,
    "Introduction turn must exist in session turns before extraction completes"
  );
  assert.equal(result.turn.turn_type, "introduction");
  assert.equal(result.turn.raw_text, "Hello I know TypeScript.");
});

test("F. extracted facts receive the application-created introduction turn as provenance", async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          skills: [{ name: "Python" }],
          education: [
            {
              qualification: "BSc Computer Science",
              institution: "University of Tech",
            },
          ],
        }),
      }),
    },
  };

  const result = await processIntroductionExtraction(
    "I study BSc Computer Science at University of Tech and know Python.",
    undefined,
    { client: mockClient }
  );

  const turnId = result.turn.turn_id;
  assert.ok(turnId, "turn_id must be assigned by application");

  // Verify education fact provenance
  const eduFact = result.draft.education.items[0];
  assert.ok(eduFact.fact_id.startsWith("fact_"), "fact_id must be generated by app");
  assert.deepEqual(eduFact.source_turn_ids, [turnId]);

  // Verify skill fact provenance
  const skillFact = result.draft.skills.items[0];
  assert.ok(skillFact.fact_id.startsWith("fact_"));
  assert.deepEqual(skillFact.source_turn_ids, [turnId]);
});

test("G. missing categories remain unknown", async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          skills: [{ name: "Python" }],
        }),
      }),
    },
  };

  const result = await processIntroductionExtraction(
    "I only know Python.",
    undefined,
    { client: mockClient }
  );

  assert.equal(result.draft.skills.status, "provided");
  assert.equal(result.draft.education.status, "unknown");
  assert.equal(result.draft.experience.status, "unknown");
  assert.equal(result.draft.projects.status, "unknown");
  assert.equal(result.draft.achievements.status, "unknown");
  assert.equal(result.draft.contact_details.status, "unknown");
  assert.equal(result.draft.job_goal.status, "unknown");
});

test("H. silence about experience does not produce confirmed_none", async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          skills: [{ name: "Rust" }],
          // model output omits experience entirely
        }),
      }),
    },
  };

  const result = await processIntroductionExtraction(
    "I code in Rust.",
    undefined,
    { client: mockClient }
  );

  assert.equal(result.draft.experience.status, "unknown");
  assert.equal(result.draft.experience.items.length, 0);
  assert.equal(result.draft.experience.confirmed_none_turn_id, undefined);
});

test("I. explicit 'I have no work experience' can produce confirmed_none for experience", async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          skills: [{ name: "Java" }],
          confirmed_absence: ["experience"],
        }),
      }),
    },
  };

  const result = await processIntroductionExtraction(
    "I know Java. I have no work experience.",
    undefined,
    { client: mockClient }
  );

  assert.equal(result.draft.experience.status, "confirmed_none");
  assert.equal(result.draft.experience.confirmed_none_turn_id, result.turn.turn_id);
  assert.equal(result.draft.experience.items.length, 0);
});

test("J. a partial contact introduction stores the provided name while missing email remains unresolved", async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          contact_details: {
            name: "Alex Taylor",
          },
        }),
      }),
    },
  };

  const result = await processIntroductionExtraction(
    "My name is Alex Taylor.",
    undefined,
    { client: mockClient }
  );

  assert.equal(result.draft.contact_details.data?.name, "Alex Taylor");
  assert.equal(result.draft.contact_details.data?.email, undefined);
  assert.equal(result.report.categories["contact_details"].resolved, false);
});

test("K. extracted facts from User A cannot be written to User B", async () => {
  const sessionA = createUserSession();
  const sessionB = createUserSession();

  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          skills: [{ name: "Kotlin" }],
        }),
      }),
    },
  };

  await processIntroductionExtraction(
    "I know Kotlin.",
    sessionA.user_id,
    { client: mockClient }
  );

  const updatedA = getUserSession(sessionA.user_id)!;
  const updatedB = getUserSession(sessionB.user_id)!;

  assert.equal(updatedA.draft.skills.items.length, 1);
  assert.equal(updatedA.draft.skills.items[0].name, "Kotlin");
  assert.equal(updatedB.draft.skills.items.length, 0);
  assert.equal(updatedB.draft.skills.status, "unknown");
});

test("L. duplicate extraction/retry does not create duplicate simple facts", async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          skills: [{ name: "Python" }],
          education: [
            {
              qualification: "Bachelor of Science",
              institution: "State University",
            },
          ],
        }),
      }),
    },
  };

  const session = createUserSession();
  const userId = session.user_id;

  // First extraction
  await processIntroductionExtraction("I know Python and study at State University.", userId, {
    client: mockClient,
  });

  // Retry / repeated extraction on the same user session
  await processIntroductionExtraction("I know Python and study at State University.", userId, {
    client: mockClient,
  });

  const updatedSession = getUserSession(userId)!;
  assert.equal(
    updatedSession.draft.skills.items.length,
    1,
    "Skills should not have duplicate Python items"
  );
  assert.equal(
    updatedSession.draft.education.items.length,
    1,
    "Education should not have duplicate items"
  );
});

test("M. an invalid model-supplied email is rejected", async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          contact_details: {
            name: "Test User",
            email: "not-an-email",
          },
        }),
      }),
    },
  };

  await assert.rejects(
    async () => {
      await extractProfileFacts("My name is Test User and email is not-an-email", {
        client: mockClient,
      });
    },
    /Model extraction output failed schema validation/,
    "Invalid model-supplied email must be rejected by Zod schema validation"
  );
});

test("N. a user correction creates a correction UserTurn", () => {
  const session = createUserSession();
  const userId = session.user_id;

  // Initial intro turn
  const introTurn = addUserTurn(userId, "introduction", "Initial intro");
  assert.equal(introTurn.turn_type, "introduction");

  // Correction turn
  const correctionTurn = addUserTurn(
    userId,
    "correction",
    "Correction: Name spelling should be Jane Smith"
  );
  assert.equal(correctionTurn.turn_type, "correction");

  const sessionNow = getUserSession(userId)!;
  assert.equal(sessionNow.turns.length, 2);
  assert.equal(sessionNow.turns[1].turn_type, "correction");
});

test("O. a correction can replace/remove an incorrectly extracted fact safely", () => {
  const session = createUserSession();
  const userId = session.user_id;

  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          skills: [{ name: "Java" }, { name: "IncorrectSkill" }],
        }),
      }),
    },
  };

  // Run extraction
  return processIntroductionExtraction("I know Java.", userId, { client: mockClient }).then((res) => {
    assert.equal(res.draft.skills.items.length, 2);
    const incorrectFact = res.draft.skills.items.find((s) => s.name === "IncorrectSkill")!;

    // Create a correction turn
    const corrTurn = addUserTurn(userId, "correction", "Remove IncorrectSkill");

    // Explicitly remove the fact
    const updatedDraft = removeFact(userId, "skills", incorrectFact.fact_id, corrTurn.turn_id);
    assert.equal(updatedDraft.skills.items.length, 1);
    assert.equal(updatedDraft.skills.items[0].name, "Java");

    // Verify updating an existing fact
    const updateTurn = addUserTurn(userId, "correction", "Update Java to Java 21");
    const updatedDraft2 = updateFact(
      userId,
      "skills",
      updatedDraft.skills.items[0].fact_id,
      updateTurn.turn_id,
      { name: "Java 21" }
    );
    assert.equal(updatedDraft2.skills.items[0].name, "Java 21");
    assert.ok(updatedDraft2.skills.items[0].source_turn_ids.includes(updateTurn.turn_id));
  });
});

test("P. explicit user 'none' action works for an eligible empty section", () => {
  const session = createUserSession();
  const userId = session.user_id;

  const corrTurn = addUserTurn(userId, "correction", "I have no projects to add.");
  const updatedDraft = markSectionConfirmedNone(userId, "projects", corrTurn.turn_id);

  assert.equal(updatedDraft.projects.status, "confirmed_none");
  assert.equal(updatedDraft.projects.confirmed_none_turn_id, corrTurn.turn_id);
});

test("Q. explicit 'none' action cannot erase an existing fact silently", () => {
  const session = createUserSession();
  const userId = session.user_id;

  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          skills: [{ name: "Python" }],
        }),
      }),
    },
  };

  return processIntroductionExtraction("I know Python.", userId, { client: mockClient }).then(() => {
    const corrTurn = addUserTurn(userId, "correction", "I have no skills");

    assert.throws(
      () => {
        markSectionConfirmedNone(userId, "skills", corrTurn.turn_id);
      },
      /Cannot mark section "skills" as confirmed_none because it already contains 1 confirmed fact/,
      "Must reject confirmed_none when items already exist"
    );

    const check = getUserSession(userId)!;
    assert.equal(check.draft.skills.status, "provided");
    assert.equal(check.draft.skills.items.length, 1);
  });
});

test("R. contact details cannot be marked confirmed_none", () => {
  const session = createUserSession();
  const userId = session.user_id;
  const turn = addUserTurn(userId, "correction", "No contact details");

  assert.throws(
    () => {
      markSectionConfirmedNone(userId, "contact_details" as any, turn.turn_id);
    },
    /Contact details cannot be marked as confirmed_none/
  );
});

test("S. job goal cannot be marked confirmed_none", () => {
  const session = createUserSession();
  const userId = session.user_id;
  const turn = addUserTurn(userId, "correction", "No job goal");

  assert.throws(
    () => {
      markSectionConfirmedNone(userId, "job_goal" as any, turn.turn_id);
    },
    /Job goal cannot be marked as confirmed_none/
  );
});

test("T. Accept Current Facts does not lock the profile", () => {
  const session = createUserSession();
  const userId = session.user_id;

  const { draft, report } = acceptInitialProfileReview(userId);
  assert.ok(draft);
  assert.ok(report);

  const sessionNow = getUserSession(userId)!;
  assert.equal(sessionNow.is_locked, false, "Profile must remain unlocked");
  assert.equal(sessionNow.confirmed_profile, null, "confirmed_profile must be null");
  assert.equal(sessionNow.initial_profile_review_accepted, true);
});

test("U. Accept Current Facts returns the deterministic completeness report", () => {
  const session = createUserSession();
  const userId = session.user_id;

  const { report } = acceptInitialProfileReview(userId);
  assert.equal(report.complete, false);
  assert.equal(report.unresolved_categories.length, 7);
});

test("V. a complete extracted/reviewed profile reports no unresolved categories", async () => {
  const mockClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          contact_details: {
            name: "Jane Doe",
            email: "jane@example.com",
          },
          education: [
            {
              qualification: "BSc Computer Science",
              institution: "Tech University",
            },
          ],
          skills: [{ name: "TypeScript" }],
          experience: [
            {
              role: "Software Intern",
              organisation: "Acme Corp",
              description: "Built web services in Node.js",
            },
          ],
          projects: [
            {
              title: "Portfolio Website",
              description: "Responsive React portfolio",
            },
          ],
          achievements: [
            {
              title: "Dean's List 2024",
            },
          ],
          job_goal: {
            primary_goal: "Junior Frontend Engineer",
          },
        }),
      }),
    },
  };

  const result = await processIntroductionExtraction("Full complete intro", undefined, {
    client: mockClient,
  });

  const { report } = acceptInitialProfileReview(result.userId);
  assert.equal(report.complete, true);
  assert.equal(report.unresolved_categories.length, 0);
});

test("W. no runtime extraction loads candidate facts from data/student_profiles.jsonl", () => {
  // Check source files of extraction service and prompt
  const extractionServiceCode = fs.readFileSync(
    path.join(process.cwd(), "src/services/profileExtractionService.ts"),
    "utf-8"
  );
  const extractionPromptCode = fs.readFileSync(
    path.join(process.cwd(), "src/prompts/profileExtractionPrompt.ts"),
    "utf-8"
  );

  assert.ok(
    !extractionServiceCode.includes("student_profiles.jsonl"),
    "profileExtractionService must not import or load student_profiles.jsonl"
  );
  assert.ok(
    extractionPromptCode.includes("Never use facts from data/student_profiles.jsonl"),
    "profileExtractionPrompt must explicitly forbid reading student_profiles.jsonl"
  );
});
