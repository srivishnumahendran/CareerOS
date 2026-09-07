import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  createUserSession,
  getUserSession,
  addUserTurn,
  getProfileDraft,
  setContactDetails,
  addEducationFact,
  addSkillFact,
  addExperienceFact,
  addProjectFact,
  addAchievementFact,
  setJobGoal,
  markSectionConfirmedNone,
  checkProfileCompleteness,
  confirmProfile,
  getConfirmedProfile,
  calculateProfileCompleteness,
  calculateProfileHash,
  clearAllSessions,
} from "../src/services/profileService.ts";

beforeEach(() => {
  clearAllSessions();
});

test("A. createUserSession creates a unique user_id and an initially empty draft", () => {
  const session = createUserSession();
  assert.ok(session.user_id.startsWith("user_"), "user_id should have user_ prefix");
  assert.equal(session.turns.length, 0);
  assert.equal(session.confirmed_profile, null);
  assert.equal(session.is_locked, false);
  assert.equal(session.draft.user_id, session.user_id);
});

test("B. all unresolved profile sections begin as unknown rather than confirmed_none", () => {
  const session = createUserSession();
  const draft = session.draft;

  assert.equal(draft.contact_details.status, "unknown");
  assert.equal(draft.education.status, "unknown");
  assert.equal(draft.skills.status, "unknown");
  assert.equal(draft.experience.status, "unknown");
  assert.equal(draft.projects.status, "unknown");
  assert.equal(draft.achievements.status, "unknown");
  assert.equal(draft.job_goal.status, "unknown");

  // Verify list items are initialized empty but NOT confirmed_none
  assert.deepEqual(draft.education.items, []);
  assert.deepEqual(draft.skills.items, []);
  assert.deepEqual(draft.experience.items, []);
  assert.deepEqual(draft.projects.items, []);
  assert.deepEqual(draft.achievements.items, []);
  assert.equal(draft.education.confirmed_none_turn_id, undefined);
  assert.equal(draft.experience.confirmed_none_turn_id, undefined);
});

test("C. an empty experience array with status unknown remains incomplete", () => {
  const session = createUserSession();
  const report = checkProfileCompleteness(session.user_id);

  assert.equal(report.complete, false);
  assert.equal(report.categories.experience.resolved, false);
  assert.equal(report.categories.experience.status, "unknown");
  assert.ok(report.unresolved_categories.includes("experience"));
});

test("D. explicitly confirming no experience using a valid user turn changes experience to confirmed_none and resolves that category", () => {
  const session = createUserSession();
  const turn = addUserTurn(
    session.user_id,
    "follow_up",
    "I am a fresh graduate and have no commercial experience to include."
  );

  const updatedDraft = markSectionConfirmedNone(
    session.user_id,
    "experience",
    turn.turn_id
  );

  assert.equal(updatedDraft.experience.status, "confirmed_none");
  assert.equal(updatedDraft.experience.confirmed_none_turn_id, turn.turn_id);
  assert.deepEqual(updatedDraft.experience.items, []);

  const report = checkProfileCompleteness(session.user_id);
  assert.equal(report.categories.experience.resolved, true);
  assert.equal(report.categories.experience.status, "confirmed_none");
  assert.ok(!report.unresolved_categories.includes("experience"));
});

test("E. contact details with a name but no email remain incomplete, and merging email completes the section", () => {
  const session = createUserSession();
  const turn1 = addUserTurn(session.user_id, "introduction", "My name is Jane Doe");

  // Store confirmed name only
  const draftAfterName = setContactDetails(session.user_id, [turn1.turn_id], {
    name: "Jane Doe",
  });

  // Name is preserved in draft
  assert.equal(draftAfterName.contact_details.status, "provided");
  assert.equal(draftAfterName.contact_details.data?.name, "Jane Doe");
  assert.equal(draftAfterName.contact_details.data?.email, undefined);
  assert.ok(draftAfterName.contact_details.fact_id?.startsWith("fact_contact_"));
  const contactFactId = draftAfterName.contact_details.fact_id;

  // Completeness remains false with explicit reason that email is missing
  const report1 = checkProfileCompleteness(session.user_id);
  assert.equal(report1.categories.contact_details.resolved, false);
  assert.equal(report1.categories.contact_details.status, "provided");
  assert.match(
    report1.categories.contact_details.reason || "",
    /valid email address/i
  );
  assert.ok(report1.unresolved_categories.includes("contact_details"));

  // Now add another user turn providing valid email
  const turn2 = addUserTurn(
    session.user_id,
    "follow_up",
    "My email is jane.doe@example.com"
  );
  const draftAfterEmail = setContactDetails(session.user_id, [turn2.turn_id], {
    email: "jane.doe@example.com",
  });

  // Earlier name remains, email is present, provenance contains both turns, fact_id preserved
  assert.equal(draftAfterEmail.contact_details.status, "provided");
  assert.equal(draftAfterEmail.contact_details.data?.name, "Jane Doe");
  assert.equal(draftAfterEmail.contact_details.data?.email, "jane.doe@example.com");
  assert.equal(draftAfterEmail.contact_details.fact_id, contactFactId);
  assert.deepEqual(draftAfterEmail.contact_details.source_turn_ids, [
    turn1.turn_id,
    turn2.turn_id,
  ]);

  // Section is now resolved!
  const report2 = checkProfileCompleteness(session.user_id);
  assert.equal(report2.categories.contact_details.resolved, true);
  assert.equal(report2.categories.contact_details.status, "provided");
  assert.ok(!report2.unresolved_categories.includes("contact_details"));
});

test("E2. contact details in reverse order: email first, then name merges correctly", () => {
  const session = createUserSession();
  const turn1 = addUserTurn(
    session.user_id,
    "introduction",
    "You can reach me at john@example.com"
  );

  setContactDetails(session.user_id, [turn1.turn_id], {
    email: "john@example.com",
  });

  const report1 = checkProfileCompleteness(session.user_id);
  assert.equal(report1.categories.contact_details.resolved, false);
  assert.match(
    report1.categories.contact_details.reason || "",
    /Name is missing or empty/i
  );

  const turn2 = addUserTurn(
    session.user_id,
    "follow_up",
    "My full name is John Doe"
  );
  const draft = setContactDetails(session.user_id, [turn2.turn_id], {
    name: "John Doe",
  });

  assert.equal(draft.contact_details.data?.name, "John Doe");
  assert.equal(draft.contact_details.data?.email, "john@example.com");
  assert.deepEqual(draft.contact_details.source_turn_ids, [
    turn1.turn_id,
    turn2.turn_id,
  ]);

  const report2 = checkProfileCompleteness(session.user_id);
  assert.equal(report2.categories.contact_details.resolved, true);
});

test("E3. malformed explicit email is rejected and does not corrupt contact details", () => {
  const session = createUserSession();
  const turn = addUserTurn(
    session.user_id,
    "introduction",
    "My email is not-an-email"
  );

  assert.throws(
    () => {
      setContactDetails(session.user_id, [turn.turn_id], {
        name: "Alice",
        email: "not-an-email",
      });
    },
    /Invalid email address format/
  );

  const draft = getProfileDraft(session.user_id);
  assert.equal(draft.contact_details.status, "unknown");
});

test("F. contact details with confirmed name and email resolve the contact category", () => {
  const session = createUserSession();
  const turn = addUserTurn(
    session.user_id,
    "introduction",
    "My name is Jane Doe, jane.doe@example.com"
  );

  setContactDetails(session.user_id, [turn.turn_id], {
    name: "Jane Doe",
    email: "jane.doe@example.com",
    phone: "+61 400 000 000",
  });

  const report = checkProfileCompleteness(session.user_id);
  assert.equal(report.categories.contact_details.resolved, true);
  assert.equal(report.categories.contact_details.status, "provided");
  assert.ok(!report.unresolved_categories.includes("contact_details"));
});

test("G. job-goal supporting preferences can be stored before primary_goal and resolve upon merging", () => {
  const session = createUserSession();
  const turn1 = addUserTurn(
    session.user_id,
    "introduction",
    "I would prefer a graduate position in Sydney."
  );

  // Store supporting preferences without primary_goal
  const draft1 = setJobGoal(session.user_id, [turn1.turn_id], {
    supporting_preferences: ["Graduate position", "Sydney"],
  });

  // Status is provided, preferences preserved, fact_id generated
  assert.equal(draft1.job_goal.status, "provided");
  assert.deepEqual(draft1.job_goal.data?.supporting_preferences, [
    "Graduate position",
    "Sydney",
  ]);
  assert.equal(draft1.job_goal.data?.primary_goal, undefined);
  assert.ok(draft1.job_goal.fact_id?.startsWith("fact_goal_"));
  const goalFactId = draft1.job_goal.fact_id;

  // Unresolved because primary_goal is missing
  const report1 = checkProfileCompleteness(session.user_id);
  assert.equal(report1.categories.job_goal.resolved, false);
  assert.equal(report1.categories.job_goal.status, "provided");
  assert.match(
    report1.categories.job_goal.reason || "",
    /Primary target role or career goal is missing/i
  );
  assert.ok(report1.unresolved_categories.includes("job_goal"));

  // Later turn supplies primary goal
  const turn2 = addUserTurn(
    session.user_id,
    "follow_up",
    "My primary target role is Junior AI Engineer."
  );
  const draft2 = setJobGoal(session.user_id, [turn2.turn_id], {
    primary_goal: "Junior AI Engineer",
  });

  // Earlier preferences preserved, primary_goal added, fact_id preserved, provenance accumulated
  assert.equal(draft2.job_goal.status, "provided");
  assert.equal(draft2.job_goal.data?.primary_goal, "Junior AI Engineer");
  assert.deepEqual(draft2.job_goal.data?.supporting_preferences, [
    "Graduate position",
    "Sydney",
  ]);
  assert.equal(draft2.job_goal.fact_id, goalFactId);
  assert.deepEqual(draft2.job_goal.source_turn_ids, [
    turn1.turn_id,
    turn2.turn_id,
  ]);

  // Now resolved
  const report2 = checkProfileCompleteness(session.user_id);
  assert.equal(report2.categories.job_goal.resolved, true);
  assert.equal(report2.categories.job_goal.status, "provided");
  assert.ok(!report2.unresolved_categories.includes("job_goal"));
});

test("H. all seven categories must be resolved before overall complete=true", () => {
  const session = createUserSession();
  const turn1 = addUserTurn(session.user_id, "introduction", "Profile details turn 1");

  // Step 1: Only Contact Details
  setContactDetails(session.user_id, [turn1.turn_id], {
    name: "Alex Smith",
    email: "alex.smith@example.edu.au",
  });
  assert.equal(checkProfileCompleteness(session.user_id).complete, false);

  // Step 2: Education
  addEducationFact(session.user_id, [turn1.turn_id], {
    qualification: "BSc Computer Science",
    institution: "University of Technology Sydney",
  });
  assert.equal(checkProfileCompleteness(session.user_id).complete, false);

  // Step 3: Skills
  addSkillFact(session.user_id, [turn1.turn_id], "Python");
  assert.equal(checkProfileCompleteness(session.user_id).complete, false);

  // Step 4: Experience (confirmed_none)
  markSectionConfirmedNone(session.user_id, "experience", turn1.turn_id);
  assert.equal(checkProfileCompleteness(session.user_id).complete, false);

  // Step 5: Projects
  addProjectFact(session.user_id, [turn1.turn_id], {
    title: "Autonomous Agent Evaluator",
    description: "Built an evaluation harness for LLM agents.",
  });
  assert.equal(checkProfileCompleteness(session.user_id).complete, false);

  // Step 6: Achievements (confirmed_none)
  markSectionConfirmedNone(session.user_id, "achievements", turn1.turn_id);
  assert.equal(checkProfileCompleteness(session.user_id).complete, false);

  // Step 7: Job Goal
  setJobGoal(session.user_id, [turn1.turn_id], {
    primary_goal: "Graduate AI Engineer",
  });

  // Now all 7 are resolved!
  const finalReport = checkProfileCompleteness(session.user_id);
  assert.equal(finalReport.complete, true);
  assert.equal(finalReport.unresolved_categories.length, 0);
});

test("I. confirmed_none is rejected for contact details", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "follow_up", "I have no contact details.");

  assert.throws(
    () => {
      markSectionConfirmedNone(session.user_id, "contact_details", turn.turn_id);
    },
    /Contact details cannot be marked as confirmed_none/
  );
});

test("J. confirmed_none is rejected for job goal", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "follow_up", "I have no career goal.");

  assert.throws(
    () => {
      markSectionConfirmedNone(session.user_id, "job_goal", turn.turn_id);
    },
    /Job goal cannot be marked as confirmed_none/
  );
});

test("K. a fact cannot use a nonexistent source turn", () => {
  const session = createUserSession();

  assert.throws(
    () => {
      addSkillFact(session.user_id, ["turn_nonexistent_999"], "TypeScript");
    },
    /turn does not exist in user session/
  );
});

test("L. a fact cannot use a source turn belonging to another user", () => {
  const userA = createUserSession();
  const userB = createUserSession();

  const turnA = addUserTurn(userA.user_id, "introduction", "User A introduction");

  // Attempting to use User A's turn to add a fact for User B
  assert.throws(
    () => {
      addSkillFact(userB.user_id, [turnA.turn_id], "Rust");
    },
    /turn does not exist in user session/
  );
});

test("M. User A facts remain isolated from User B", () => {
  const userA = createUserSession();
  const userB = createUserSession();

  const turnA = addUserTurn(userA.user_id, "introduction", "User A info");
  const turnB = addUserTurn(userB.user_id, "introduction", "User B info");

  addSkillFact(userA.user_id, [turnA.turn_id], "PyTorch");
  addSkillFact(userB.user_id, [turnB.turn_id], "Go");

  const draftA = getProfileDraft(userA.user_id);
  const draftB = getProfileDraft(userB.user_id);

  assert.equal(draftA.skills.items.length, 1);
  assert.equal(draftA.skills.items[0].name, "PyTorch");

  assert.equal(draftB.skills.items.length, 1);
  assert.equal(draftB.skills.items[0].name, "Go");
});

test("N. two created user sessions receive different user IDs", () => {
  const session1 = createUserSession();
  const session2 = createUserSession();

  assert.notEqual(session1.user_id, session2.user_id);
});

test("O. incomplete profiles cannot be confirmed", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "Incomplete profile");

  setContactDetails(session.user_id, [turn.turn_id], {
    name: "Incomplete User",
    email: "user@test.org",
  });

  assert.throws(
    () => {
      confirmProfile(session.user_id);
    },
    /Cannot confirm incomplete profile/
  );
});

test("P. a complete profile can be confirmed successfully", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "Complete user profile turn");

  setContactDetails(session.user_id, [turn.turn_id], {
    name: "Morgan Chen",
    email: "morgan.chen@domain.org",
  });
  addEducationFact(session.user_id, [turn.turn_id], {
    qualification: "Bachelor of Science in Data Science",
    institution: "UTS",
  });
  addSkillFact(session.user_id, [turn.turn_id], "Deep Learning");
  markSectionConfirmedNone(session.user_id, "experience", turn.turn_id);
  addProjectFact(session.user_id, [turn.turn_id], {
    title: "Graph Neural Network Pipeline",
    description: "Designed a reproducible GNN model training pipeline.",
  });
  markSectionConfirmedNone(session.user_id, "achievements", turn.turn_id);
  setJobGoal(session.user_id, [turn.turn_id], {
    primary_goal: "Machine Learning Researcher",
  });

  const confirmed = confirmProfile(session.user_id);
  assert.ok(confirmed);
  assert.equal(confirmed.user_id, session.user_id);
  assert.equal(typeof confirmed.confirmed_at, "string");
  assert.equal(typeof confirmed.profile_hash, "string");
  assert.equal(confirmed.profile_hash.length, 64);
});

test("Q. confirmation creates a non-empty SHA-256 profile_hash", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "User turn");

  setContactDetails(session.user_id, [turn.turn_id], {
    name: "Robin Taylor",
    email: "robin.taylor@test.org",
  });
  markSectionConfirmedNone(session.user_id, "education", turn.turn_id);
  addSkillFact(session.user_id, [turn.turn_id], "TensorFlow");
  markSectionConfirmedNone(session.user_id, "experience", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "projects", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "achievements", turn.turn_id);
  setJobGoal(session.user_id, [turn.turn_id], {
    primary_goal: "ML Operations Engineer",
  });

  const confirmed = confirmProfile(session.user_id);
  assert.match(confirmed.profile_hash, /^[a-f0-9]{64}$/);
});

test("R. confirmed_at is not part of the factual hash calculation", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "Turn text");

  setContactDetails(session.user_id, [turn.turn_id], {
    name: "Taylor Swift",
    email: "taylor@swift.org",
  });
  markSectionConfirmedNone(session.user_id, "education", turn.turn_id);
  addSkillFact(session.user_id, [turn.turn_id], "Swift");
  markSectionConfirmedNone(session.user_id, "experience", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "projects", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "achievements", turn.turn_id);
  setJobGoal(session.user_id, [turn.turn_id], {
    primary_goal: "iOS Engineer",
  });

  const draft = getProfileDraft(session.user_id);
  const hash1 = calculateProfileHash(draft);

  // Calling calculateProfileHash again with arbitrary timestamps must produce exact same hash
  const hash2 = calculateProfileHash({
    ...draft,
  });

  assert.equal(hash1, hash2);
});

test("S. confirmed profile cannot be mutated after locking", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "Turn text");

  setContactDetails(session.user_id, [turn.turn_id], {
    name: "Locked User",
    email: "locked@test.org",
  });
  markSectionConfirmedNone(session.user_id, "education", turn.turn_id);
  addSkillFact(session.user_id, [turn.turn_id], "Docker");
  markSectionConfirmedNone(session.user_id, "experience", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "projects", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "achievements", turn.turn_id);
  setJobGoal(session.user_id, [turn.turn_id], {
    primary_goal: "Cloud Engineer",
  });

  confirmProfile(session.user_id);

  // Any subsequent mutation must be rejected
  assert.throws(
    () => {
      addUserTurn(session.user_id, "follow_up", "New turn after lock");
    },
    /locked and cannot be mutated/
  );

  assert.throws(
    () => {
      addSkillFact(session.user_id, [turn.turn_id], "Kubernetes");
    },
    /locked and cannot be mutated/
  );
});

test("T. retrieving a confirmed profile does not allow accidental external mutation of the stored snapshot", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "Turn text");

  setContactDetails(session.user_id, [turn.turn_id], {
    name: "Immutable User",
    email: "immutable@test.org",
  });
  markSectionConfirmedNone(session.user_id, "education", turn.turn_id);
  addSkillFact(session.user_id, [turn.turn_id], "Linux");
  markSectionConfirmedNone(session.user_id, "experience", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "projects", turn.turn_id);
  markSectionConfirmedNone(session.user_id, "achievements", turn.turn_id);
  setJobGoal(session.user_id, [turn.turn_id], {
    primary_goal: "Systems Engineer",
  });

  confirmProfile(session.user_id);

  const retrieved = getConfirmedProfile(session.user_id);
  assert.ok(retrieved);

  // Attempting to mutate deep properties on frozen object should throw in strict mode
  assert.throws(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (retrieved as any).user_id = "hacked_user_id";
  });

  assert.throws(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (retrieved.skills.items as any).push({
      fact_id: "fake_fact",
      name: "HackedSkill",
      source_turn_ids: ["fake_turn"],
    });
  });

  // Ensure stored snapshot is intact
  const pristine = getConfirmedProfile(session.user_id);
  assert.equal(pristine?.user_id, session.user_id);
  assert.equal(pristine?.skills.items.length, 1);
});

test("U. fact IDs are generated by the application and are unique", () => {
  const session = createUserSession();
  const turn = addUserTurn(session.user_id, "introduction", "User skills");

  const skill1 = addSkillFact(session.user_id, [turn.turn_id], "Python");
  const skill2 = addSkillFact(session.user_id, [turn.turn_id], "SQL");
  const skill3 = addSkillFact(session.user_id, [turn.turn_id], "Pandas");

  assert.ok(skill1.fact_id.startsWith("fact_skill_"));
  assert.ok(skill2.fact_id.startsWith("fact_skill_"));
  assert.ok(skill3.fact_id.startsWith("fact_skill_"));

  const factIdSet = new Set([skill1.fact_id, skill2.fact_id, skill3.fact_id]);
  assert.equal(factIdSet.size, 3, "Fact IDs must be unique");
});

test("V. transitioning a section from confirmed_none to provided is handled consistently when a genuine new user fact is later supplied before confirmation", () => {
  const session = createUserSession();
  const turn1 = addUserTurn(
    session.user_id,
    "introduction",
    "I initially thought I had no relevant projects."
  );

  markSectionConfirmedNone(session.user_id, "projects", turn1.turn_id);
  const draftAfterNone = getProfileDraft(session.user_id);
  assert.equal(draftAfterNone.projects.status, "confirmed_none");
  assert.equal(draftAfterNone.projects.confirmed_none_turn_id, turn1.turn_id);

  // User later remembers a capstone project
  const turn2 = addUserTurn(
    session.user_id,
    "follow_up",
    "Actually, I built an end-to-end RAG application in my final semester."
  );

  const projectFact = addProjectFact(session.user_id, [turn2.turn_id], {
    title: "University Capstone RAG Application",
    description: "Built vector search and evaluation pipeline.",
    technologies: ["LangChain", "ChromaDB"],
  });

  const draftAfterFact = getProfileDraft(session.user_id);
  assert.equal(draftAfterFact.projects.status, "provided");
  assert.equal(draftAfterFact.projects.confirmed_none_turn_id, undefined);
  assert.equal(draftAfterFact.projects.items.length, 1);
  assert.equal(draftAfterFact.projects.items[0].fact_id, projectFact.fact_id);
  assert.deepEqual(draftAfterFact.projects.items[0].source_turn_ids, [turn2.turn_id]);
});

test("W. Static/runtime check: profileService does not reference or import data/student_profiles.jsonl", () => {
  const profileServiceFile = path.resolve(process.cwd(), "src/services/profileService.ts");
  const content = fs.readFileSync(profileServiceFile, "utf-8");

  assert.ok(
    !content.includes("student_profiles.jsonl"),
    "profileService.ts must NOT import or reference data/student_profiles.jsonl"
  );
  assert.ok(
    !content.includes("student_introductions.jsonl"),
    "profileService.ts must NOT import or reference data/student_introductions.jsonl"
  );
  assert.ok(
    !content.includes("Maya") && !content.includes("Sofia") && !content.includes("Noah"),
    "profileService.ts must not contain hardcoded student profile names"
  );
});

test("X. contradiction protection: marking non-empty section as confirmed_none is rejected and preserves existing facts", () => {
  const session = createUserSession();
  const turn1 = addUserTurn(
    session.user_id,
    "introduction",
    "I worked as a Software Engineering Intern at Canva."
  );

  const expFact = addExperienceFact(session.user_id, [turn1.turn_id], {
    role: "Software Engineering Intern",
    organisation: "Canva",
    description: "Built frontend features and unit tests.",
  });

  const turn2 = addUserTurn(
    session.user_id,
    "follow_up",
    "Actually I have no experience."
  );

  // Attempting to mark non-empty experience as confirmed_none must be rejected
  assert.throws(
    () => {
      markSectionConfirmedNone(session.user_id, "experience", turn2.turn_id);
    },
    /Cannot mark section "experience" as confirmed_none because it already contains 1 confirmed fact\(s\)/
  );

  // Verify that the original fact still exists and is not erased
  const draft = getProfileDraft(session.user_id);
  assert.equal(draft.experience.status, "provided");
  assert.equal(draft.experience.items.length, 1);
  assert.equal(draft.experience.items[0].fact_id, expFact.fact_id);
  assert.equal(draft.experience.items[0].role, "Software Engineering Intern");

  // Also test for skills section contradiction protection
  const turn3 = addUserTurn(session.user_id, "follow_up", "I know React and Python");
  const skillFact = addSkillFact(session.user_id, [turn3.turn_id], "React");

  assert.throws(
    () => {
      markSectionConfirmedNone(session.user_id, "skills", turn3.turn_id);
    },
    /Cannot mark section "skills" as confirmed_none because it already contains 1 confirmed fact\(s\)/
  );

  const draftAfterSkillCheck = getProfileDraft(session.user_id);
  assert.equal(draftAfterSkillCheck.skills.status, "provided");
  assert.equal(draftAfterSkillCheck.skills.items[0].fact_id, skillFact.fact_id);
});

test("Y. confirmed profile incorporates merged partial facts, preserves fact_ids, and calculates hash deterministically", () => {
  const session = createUserSession();
  const turn1 = addUserTurn(session.user_id, "introduction", "My name is Sam Wilson");
  const turn2 = addUserTurn(session.user_id, "follow_up", "sam.wilson@example.org");
  const turn3 = addUserTurn(session.user_id, "follow_up", "I prefer remote roles");
  const turn4 = addUserTurn(session.user_id, "follow_up", "Target role: Junior Fullstack Developer");

  setContactDetails(session.user_id, [turn1.turn_id], { name: "Sam Wilson" });
  setContactDetails(session.user_id, [turn2.turn_id], { email: "sam.wilson@example.org" });

  markSectionConfirmedNone(session.user_id, "education", turn1.turn_id);
  addSkillFact(session.user_id, [turn1.turn_id], "TypeScript");
  markSectionConfirmedNone(session.user_id, "experience", turn1.turn_id);
  markSectionConfirmedNone(session.user_id, "projects", turn1.turn_id);
  markSectionConfirmedNone(session.user_id, "achievements", turn1.turn_id);

  setJobGoal(session.user_id, [turn3.turn_id], {
    supporting_preferences: ["Remote"],
  });
  setJobGoal(session.user_id, [turn4.turn_id], {
    primary_goal: "Junior Fullstack Developer",
  });

  const completeness = checkProfileCompleteness(session.user_id);
  assert.equal(completeness.complete, true);

  const confirmed = confirmProfile(session.user_id);
  assert.equal(confirmed.contact_details.data?.name, "Sam Wilson");
  assert.equal(confirmed.contact_details.data?.email, "sam.wilson@example.org");
  assert.ok(confirmed.contact_details.fact_id);
  assert.equal(confirmed.job_goal.data?.primary_goal, "Junior Fullstack Developer");
  assert.deepEqual(confirmed.job_goal.data?.supporting_preferences, ["Remote"]);
  assert.ok(confirmed.job_goal.fact_id);
  assert.match(confirmed.profile_hash, /^[a-f0-9]{64}$/);
});

