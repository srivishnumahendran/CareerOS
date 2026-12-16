import test from "node:test";
import assert from "node:assert/strict";
import {
  createUserSession,
  clearAllSessions,
  addUserTurn,
  addEducationFact,
  addSkillFact,
  addExperienceFact,
  setContactDetails,
  setJobGoal,
  getProfileDraft,
  getUserSession,
} from "../src/services/profileService.ts";
import { profileTool } from "../src/agent-tools/profileTool.ts";
import { getAgentTool } from "../src/agent-tools/registry.ts";
import {
  AgentActionSchema,
  AgentToolCallActionSchema,
  AgentAskUserActionSchema,
  AgentFinalAnswerActionSchema,
} from "../src/types/agent.ts";
import {
  getOrCreateAgentState,
  resetAgentState,
  runAgentLoop,
  handleAgentUserTurn,
  MAX_AGENT_STEPS,
} from "../src/services/agentService.ts";

test("Agent & ProfileTool: Tool registry returns registered tools", () => {
  const tool = getAgentTool("profile_tool");
  assert.ok(tool, "profile_tool must be registered");
  assert.equal(tool.name, "profile_tool");

  const retrievalTool = getAgentTool("job_retrieval_tool");
  assert.ok(retrievalTool, "job_retrieval_tool must be registered");
});

test("Agent & ProfileTool: AgentAction strictly validates discriminated union types", () => {
  // Valid tool_call
  const validToolCall = {
    type: "tool_call",
    tool: "profile_tool",
    arguments: { userId: "user-1", operation: "inspect_completeness" },
  };
  assert.ok(AgentToolCallActionSchema.safeParse(validToolCall).success);
  assert.ok(AgentActionSchema.safeParse(validToolCall).success);

  // Valid ask_user
  const validAskUser = {
    type: "ask_user",
    question: "Do you have any work experience or internships?",
  };
  assert.ok(AgentAskUserActionSchema.safeParse(validAskUser).success);
  assert.ok(AgentActionSchema.safeParse(validAskUser).success);

  // Valid final_answer
  const validFinalAnswer = {
    type: "final_answer",
    message: "Your profile is complete and ready for confirmation.",
  };
  assert.ok(AgentFinalAnswerActionSchema.safeParse(validFinalAnswer).success);
  assert.ok(AgentActionSchema.safeParse(validFinalAnswer).success);

  // Invalid types must be rejected
  const invalidAction = {
    type: "unknown_action",
    payload: {},
  };
  assert.equal(AgentActionSchema.safeParse(invalidAction).success, false);
});

test("Agent & ProfileTool: profile_tool inspect_profile and inspect_completeness", async () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;

  const inspectResult = await profileTool.execute({
    userId,
    operation: "inspect_profile",
  });
  assert.equal(inspectResult.success, true);
  assert.equal(inspectResult.operation, "inspect_profile");
  assert.ok(inspectResult.draft);
  assert.equal(inspectResult.completeness.complete, false);
  assert.ok(inspectResult.unresolved_categories.includes("contact_details"));

  const completenessResult = await profileTool.execute({
    userId,
    operation: "inspect_completeness",
  });
  assert.equal(completenessResult.success, true);
  assert.equal(completenessResult.operation, "inspect_completeness");
  assert.equal(completenessResult.completeness.complete, false);
});

test("Agent & ProfileTool: profile_tool rejects marking non-empty section as confirmed_none", async () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;

  const turn = addUserTurn(userId, "introduction", "I have experience as a researcher.");
  const { addExperienceFact } = await import("../src/services/profileService.ts");
  addExperienceFact(userId, [turn.turn_id], {
    role: "Researcher",
    organisation: "Lab",
  });

  // Attempt to mark experience as confirmed_none via profile_tool
  const result = await profileTool.execute({
    userId,
    operation: "mark_confirmed_none",
    category: "experience",
  });

  assert.equal(result.success, false);
  assert.ok(
    result.error?.includes("already contains"),
    "Must return clear failure observation explaining that candidate facts already exist"
  );
});

test("Agent & ProfileTool: autonomous agent loop pauses on ask_user and records trace", async () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  resetAgentState(userId);

  // Run loop with simulated ask_user
  const state = await runAgentLoop(userId, {
    maxStepsThisTurn: 1,
    mockAction: {
      type: "ask_user",
      question: "Could you provide your email address?",
    },
  });

  assert.equal(state.status, "waiting_for_user");
  assert.equal(state.last_question, "Could you provide your email address?");
  assert.equal(state.step_count, 1);
  assert.equal(state.trace.length, 1);
  assert.equal(state.trace[0].action.type, "ask_user");
});

test("Agent & ProfileTool: agent loop respects hard-coded step limit of 12 steps", async () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  const state = resetAgentState(userId);
  state.step_count = MAX_AGENT_STEPS; // Pre-set to 12

  const finalState = await runAgentLoop(userId);
  assert.equal(finalState.status, "step_limit_reached");
  assert.ok(finalState.stop_reason?.includes("12"));
});

test("Agent & ProfileTool: candidate answering explicit absence marks confirmed_none and resolves category", async () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  resetAgentState(userId);

  // Setup partial profile
  const t = addUserTurn(userId, "introduction", "Initial intro");
  setContactDetails(userId, [t.turn_id], { name: "Test", email: "test@example.com" });
  setJobGoal(userId, [t.turn_id], { primary_goal: "Developer" });
  addEducationFact(userId, [t.turn_id], { qualification: "BSc", institution: "Uni" });
  addSkillFact(userId, [t.turn_id], "Python");

  // User states no experience
  const updatedState = await handleAgentUserTurn(userId, "I have no work experience.");
  const draft = getProfileDraft(userId);
  assert.equal(draft.experience.status, "confirmed_none");
  assert.ok(updatedState.step_count > 0);
});

test("Agent & ProfileTool: multi-evidence user turn extracts facts, multiple absences, avoids turn duplication, and respects contradiction safeguards", async () => {
  clearAllSessions();
  const session = createUserSession();
  const userId = session.user_id;
  resetAgentState(userId);

  // Setup partial profile with an introduction turn
  const t1 = addUserTurn(userId, "introduction", "Hello, I am Alex.");
  setContactDetails(userId, [t1.turn_id], { name: "Alex Smith", email: "alex@example.com" });
  addEducationFact(userId, [t1.turn_id], { qualification: "BSc Computer Science", institution: "Tech University" });

  const turnsAfterIntro = getUserSession(userId)!.turns.length;

  // Single user turn with:
  // - absence of experience
  // - absence of achievements
  // - project with technologies
  // - target role
  const multiEvidenceText =
    "I have no professional work experience and no achievements to add. I built a dashboard project using Python and SQL. I am looking for a graduate data analyst role.";

  const updatedState = await handleAgentUserTurn(userId, multiEvidenceText);

  // 1. Single user turn recorded in session.turns (not duplicated)
  const currentSession = getUserSession(userId)!;
  assert.equal(currentSession.turns.length, turnsAfterIntro + 1);
  assert.equal(currentSession.turns[currentSession.turns.length - 1].raw_text, multiEvidenceText);

  // 2. Both absences applied
  const draft = getProfileDraft(userId);
  assert.equal(draft.experience.status, "confirmed_none");
  assert.equal(draft.achievements.status, "confirmed_none");

  // 3. Project extracted and applied
  assert.ok(draft.projects.items.length >= 1);
  assert.ok(draft.projects.items.some((p) => p.title.toLowerCase().includes("dashboard")));

  // 4. Job goal extracted and applied
  assert.ok(draft.job_goal.data?.primary_goal?.toLowerCase().includes("analyst"));

  // 5. Skills extracted and applied
  assert.ok(draft.skills.items.some((s) => s.name.toLowerCase() === "python"));
  assert.ok(draft.skills.items.some((s) => s.name.toLowerCase() === "sql"));

  // 6. Trace contains model-selected profile_tool execution with process_pending_user_turn
  const profileToolStep = updatedState.trace.find(
    (t) =>
      t.action.type === "tool_call" &&
      t.tool === "profile_tool" &&
      (t.tool_arguments as any)?.operation === "process_pending_user_turn"
  );
  assert.ok(profileToolStep, "Trace must include model-selected profile_tool process_pending_user_turn step");

  // 7. Contradiction safeguard: user with existing experience cannot overwrite with confirmed_none
  const userSessionWithExp = createUserSession();
  const u2Id = userSessionWithExp.user_id;
  resetAgentState(u2Id);
  const u2t = addUserTurn(u2Id, "introduction", "I have 2 years of experience as Software Engineer at Acme.");
  addExperienceFact(u2Id, [u2t.turn_id], { role: "Software Engineer", organisation: "Acme Corp" });
  assert.equal(getUserSession(u2Id)!.draft.experience.items.length, 1);

  // User later sends statement containing "no experience"
  await handleAgentUserTurn(u2Id, "I have no experience to add now.");
  const u2Draft = getProfileDraft(u2Id);
  // Experience must NOT be converted to confirmed_none because items already exist!
  assert.equal(u2Draft.experience.items.length, 1);
  assert.equal(u2Draft.experience.status, "provided");
});
