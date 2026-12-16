import { Type } from "@google/genai";
import { getGeminiClient } from "./gemini.ts";
import { withTimeout } from "./asyncUtils.ts";
import { getServerConfig } from "../server/config.ts";
import {
  AgentAction,
  AgentActionSchema,
  AgentState,
  AgentTraceEvent,
} from "../types/agent.ts";
import {
  getUserSession,
  calculateProfileCompleteness,
  checkProfileCompleteness,
  addUserTurn,
  getConfirmedProfile,
} from "./profileService.ts";
import { getAgentTool } from "../agent-tools/registry.ts";
import type { RetrievalResult } from "../types/retrieval.ts";
import type { ProfileCategory } from "../types/profile.ts";

export const MAX_AGENT_STEPS = 12;
const agentStateStore = new Map<string, AgentState>();
const agentRunQueue = new Map<string, Promise<AgentState>>();

/** Removes one candidate's agent state (used by inactivity cleanup). */
export function deleteAgentState(userId: string): void {
  agentStateStore.delete(userId);
  agentRunQueue.delete(userId);
}

export function getOrCreateAgentState(userId: string): AgentState {
  let state = agentStateStore.get(userId);
  if (!state) {
    state = {
      user_id: userId,
      step_count: 0,
      max_steps: MAX_AGENT_STEPS,
      trace: [],
      status: "idle",
    };
    agentStateStore.set(userId, state);
  }
  return state;
}

export function resetAgentState(userId: string): AgentState {
  const state: AgentState = {
    user_id: userId,
    step_count: 0,
    max_steps: MAX_AGENT_STEPS,
    trace: [],
    status: "idle",
  };
  agentStateStore.set(userId, state);
  return state;
}

export const AGENT_SYSTEM_INSTRUCTION = `
You are an evidence-grounded profile-completion agent for a CV Builder.

ROLE
Complete the current user's reusable profile using only their own accepted introduction, corrections, follow-up answers and tool Observations.

ACTIONS
Return exactly one JSON Action:
1. {"type":"tool_call","tool":"profile_tool","arguments":{"userId":"...","operation":"process_pending_user_turn","turn_id":"..."}}
2. {"type":"ask_user","question":"..."}
3. {"type":"final_answer","message":"..."}

RULES
- Never invent candidate facts.
- Never use a job description as candidate evidence.
- Never use another user's information or student_profiles.jsonl as runtime evidence.
- Never choose or invent fact IDs, source turn IDs, profile hashes or confirmation timestamps.
- If a pending user turn exists, process it through profile_tool before asking another question.
- Ask only about currently unresolved categories.
- Do not ask again about a resolved category.
- Keep questions concise and useful; group only closely related missing details.
- Deterministic application completeness decides whether the profile is complete.
- If complete, return final_answer.
`.trim();

const AGENT_ACTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    type: { type: Type.STRING, enum: ["tool_call", "ask_user", "final_answer"] },
    tool: { type: Type.STRING },
    arguments: {
      type: Type.OBJECT,
      properties: {
        userId: { type: Type.STRING },
        operation: { type: Type.STRING },
        turn_id: { type: Type.STRING },
      },
    },
    question: { type: Type.STRING },
    message: { type: Type.STRING },
  },
  required: ["type"],
};

function parseModelActionPayload(raw: unknown): AgentAction | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.type === "tool_call") {
    const args = obj.arguments && typeof obj.arguments === "object"
      ? (obj.arguments as Record<string, unknown>)
      : {};
    const candidate = {
      type: "tool_call" as const,
      tool: typeof obj.tool === "string" ? obj.tool : "",
      arguments: Object.fromEntries(
        Object.entries(args).filter(([, value]) => value !== undefined && value !== null)
      ),
    };
    const parsed = AgentActionSchema.safeParse(candidate);
    return parsed.success ? parsed.data : null;
  }
  if (obj.type === "ask_user") {
    const candidate = {
      type: "ask_user" as const,
      question: typeof obj.question === "string" ? obj.question : "",
    };
    const parsed = AgentActionSchema.safeParse(candidate);
    return parsed.success ? parsed.data : null;
  }
  if (obj.type === "final_answer") {
    const candidate = {
      type: "final_answer" as const,
      message: typeof obj.message === "string" ? obj.message : "",
    };
    const parsed = AgentActionSchema.safeParse(candidate);
    return parsed.success ? parsed.data : null;
  }
  return null;
}

export function getTargetedQuestionForCategory(category: string, reason?: string): string {
  switch (category) {
    case "contact_details":
      return "Please provide the missing contact detail needed to complete your profile (name and email are required).";
    case "education":
      return "Please share the education you want included, or explicitly tell me if you have none to add.";
    case "skills":
      return "What skills, programming languages, tools or technologies would you like included? If none, please say so explicitly.";
    case "experience":
      return "Please share any work, internship or volunteer experience you want included. If you have none, please state that explicitly.";
    case "projects":
      return "Please share the name or title of a project you want included, or explicitly tell me if you have no projects to add.";
    case "achievements":
      return "Please share any achievement, award or relevant activity you want included, or explicitly confirm that you have none to add.";
    case "job_goal":
      return "What is your primary target role or career goal?";
    default:
      return reason || `Please provide information for ${category.replaceAll("_", " ")}.`;
  }
}

function getAlternateQuestionForCategory(category: string, reason?: string): string {
  switch (category) {
    case "contact_details":
      return "Your contact details are still incomplete. Please provide the missing name or valid email address.";
    case "education":
      return "Education is still unresolved. Please provide a qualification and institution, or reply exactly that you have no education to add.";
    case "skills":
      return "Skills are still unresolved. List one or more skills (for example, Python, SQL), or say that you have no skills to add.";
    case "experience":
      return "Experience is still unresolved. Give a work/internship/volunteer role, or say that you have no experience to add.";
    case "projects":
      return "Projects are still unresolved. Give a project name/title, or say that you have no projects to add.";
    case "achievements":
      return "Achievements are still unresolved. Give an achievement/activity, or say that you have no achievements to add.";
    case "job_goal":
      return "Your job goal is still unresolved. Please state the target role you want this profile to support.";
    default:
      return reason || `The ${category.replaceAll("_", " ")} category is still unresolved. Please answer it directly.`;
  }
}

export function inferQuestionCategory(
  question: string,
  unresolved: readonly string[] = []
): ProfileCategory | undefined {
  const q = String(question || "").toLowerCase();
  const candidates: Array<[ProfileCategory, RegExp]> = [
    ["projects", /\bproject\b|portfolio|capstone|final[- ]year/],
    ["achievements", /achievement|award|honou?r|activity|hackathon|recognition/],
    ["experience", /experience|work|internship|employment|volunteer|job history/],
    ["education", /education|degree|qualification|university|college|school|study|studying/],
    ["contact_details", /contact|email|e-mail|full name|your name|phone|location/],
    ["job_goal", /career goal|job goal|target role|target job|role or career|position.*target/],
    ["skills", /\bskills?\b|programming language|tools? or technologies|technolog(?:y|ies)/],
  ];

  for (const [category, pattern] of candidates) {
    if (pattern.test(q)) return category;
  }
  return unresolved.length ? (unresolved[0] as ProfileCategory) : undefined;
}

function normalizeQuestion(value: string | undefined): string {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type SelectedAction = { action: AgentAction; selection_source: "model" | "controller_fallback" };

function safeFallbackAction(userId: string, state: AgentState): SelectedAction {
  const session = getUserSession(userId);
  if (!session) throw new Error(`User session not found for ${userId}`);
  const completeness = calculateProfileCompleteness(session.draft);

  if (state.pending_turn_id) {
    return {
      action: {
        type: "tool_call",
        tool: "profile_tool",
        arguments: {
          userId,
          operation: "process_pending_user_turn",
          turn_id: state.pending_turn_id,
        },
      },
      selection_source: "controller_fallback",
    };
  }
  if (completeness.complete) {
    return {
      action: {
        type: "final_answer",
        message: "All required profile categories are resolved. Please review and confirm the profile before job matching.",
      },
      selection_source: "controller_fallback",
    };
  }
  const category = completeness.unresolved_categories[0];
  const primaryQuestion = getTargetedQuestionForCategory(
    category,
    completeness.reasons[category]
  );
  const question =
    state.last_question && normalizeQuestion(state.last_question) === normalizeQuestion(primaryQuestion)
      ? getAlternateQuestionForCategory(category, completeness.reasons[category])
      : primaryQuestion;
  return {
    action: {
      type: "ask_user",
      question,
    },
    selection_source: "controller_fallback",
  };
}

async function selectModelAction(
  userId: string,
  state: AgentState,
  options?: { mockAction?: AgentAction }
): Promise<SelectedAction> {
  if (options?.mockAction) {
    return { action: options.mockAction, selection_source: "controller_fallback" };
  }

  const session = getUserSession(userId);
  if (!session) throw new Error(`User session not found for ${userId}`);
  const completeness = calculateProfileCompleteness(session.draft);
  const config = getServerConfig();
  const apiKey = config.GEMINI_API_KEY;

  if (!apiKey || apiKey === "YOUR_GEMINI_API_KEY") {
    return safeFallbackAction(userId, state);
  }

  const prompt = `
Current user_id: ${userId}
Pending turn_id: ${state.pending_turn_id || "none"}
Complete: ${completeness.complete}
Unresolved categories: ${JSON.stringify(completeness.unresolved_categories)}
Reasons: ${JSON.stringify(completeness.reasons)}
Previous user-facing question: ${JSON.stringify(state.last_question || "none")}
Previous question category: ${state.last_asked_category || "none"}
Pending answer context category: ${state.pending_turn_context_category || "none"}
Current section statuses:
- contact_details=${session.draft.contact_details.status}
- education=${session.draft.education.status}
- skills=${session.draft.skills.status}
- experience=${session.draft.experience.status}
- projects=${session.draft.projects.status}
- achievements=${session.draft.achievements.status}
- job_goal=${session.draft.job_goal.status}

Choose the single safest next Action. If Pending turn_id is not "none", choose profile_tool/process_pending_user_turn for that exact turn before asking another question. Never repeat the previous user-facing question verbatim; if the same category is still unresolved, ask a narrower question that directly addresses its current deterministic reason.
`.trim();

  try {
    const ai = getGeminiClient();
    const response: any = await withTimeout(
      ai.models.generateContent({
        model: config.GEMINI_GENERATION_MODEL,
        contents: prompt,
        config: {
          systemInstruction: AGENT_SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: AGENT_ACTION_RESPONSE_SCHEMA,
        },
      }),
      8000,
      "Agent action selection"
    );
    const rawText = response.text?.trim();
    if (!rawText) return safeFallbackAction(userId, state);
    const action = parseModelActionPayload(JSON.parse(rawText));
    if (!action) return safeFallbackAction(userId, state);
    if (state.pending_turn_id) {
      const isRequiredToolCall =
        action.type === "tool_call" &&
        action.tool === "profile_tool" &&
        (action.arguments as Record<string, unknown>).operation === "process_pending_user_turn" &&
        (action.arguments as Record<string, unknown>).turn_id === state.pending_turn_id;
      if (!isRequiredToolCall) return safeFallbackAction(userId, state);
    }
    if (action.type === "final_answer" && !completeness.complete) {
      return safeFallbackAction(userId, state);
    }
    if (action.type === "tool_call" && action.tool !== "profile_tool") {
      return safeFallbackAction(userId, state);
    }
    if (action.type === "ask_user") {
      const askedCategory = inferQuestionCategory(
        action.question,
        completeness.unresolved_categories
      );
      if (!askedCategory || !completeness.unresolved_categories.includes(askedCategory)) {
        return safeFallbackAction(userId, state);
      }
    }
    if (
      action.type === "ask_user" &&
      state.last_question &&
      normalizeQuestion(action.question) === normalizeQuestion(state.last_question)
    ) {
      // Do not let the model trap the user in an identical-question loop.
      // Recompute the deterministic unresolved category and use a targeted fallback instead.
      return safeFallbackAction(userId, state);
    }
    return { action, selection_source: "model" };
  } catch {
    return safeFallbackAction(userId, state);
  }
}

async function runAgentLoopInternal(
  userId: string,
  options?: { maxStepsThisTurn?: number; mockAction?: AgentAction }
): Promise<AgentState> {
  const state = getOrCreateAgentState(userId);
  // Idempotency guard: if another request has already produced a question and there is
  // no pending user answer, do not append another ask_user event. This protects the
  // development UI from React StrictMode/double-click/concurrent POST duplicates.
  if (state.status === "waiting_for_user" && !state.pending_turn_id) return state;
  state.status = "running";
  const maxStepsThisTurn = options?.maxStepsThisTurn ?? 5;
  let stepsTaken = 0;

  while (stepsTaken < maxStepsThisTurn) {
    if (state.step_count >= state.max_steps) {
      state.status = "step_limit_reached";
      state.stop_reason = `Max agent steps (${state.max_steps}) reached.`;
      break;
    }

    const before = checkProfileCompleteness(userId);
    const stepNumber = state.step_count + 1;
    let selected: SelectedAction;
    try {
      selected = await selectModelAction(userId, state, options);
    } catch (error) {
      state.status = "error";
      state.stop_reason = (error as Error).message;
      break;
    }

    const validated = AgentActionSchema.safeParse(selected.action);
    if (!validated.success) {
      state.trace.push({
        step: stepNumber,
        timestamp: new Date().toISOString(),
        action: selected.action,
        selection_source: selected.selection_source,
        error: `Action validation failed: ${validated.error.message}`,
      });
      state.step_count++;
      stepsTaken++;
      continue;
    }

    const action = validated.data;
    if (action.type === "ask_user") {
      state.trace.push({
        step: stepNumber,
        timestamp: new Date().toISOString(),
        action,
        selection_source: selected.selection_source,
      });
      state.step_count++;
      state.status = "waiting_for_user";
      state.last_question = action.question;
      state.last_asked_category = inferQuestionCategory(
        action.question,
        before.unresolved_categories
      );
      break;
    }

    if (action.type === "final_answer") {
      state.trace.push({
        step: stepNumber,
        timestamp: new Date().toISOString(),
        action,
        selection_source: selected.selection_source,
      });
      state.step_count++;
      state.status = "completed";
      state.last_question = undefined;
      state.last_asked_category = undefined;
      break;
    }

    const tool = getAgentTool(action.tool);
    let observation: Record<string, unknown>;
    let errorMessage: string | undefined;
    const executionArguments: Record<string, unknown> = { ...action.arguments };
    if (
      action.tool === "profile_tool" &&
      executionArguments.operation === "process_pending_user_turn" &&
      state.pending_turn_context_category
    ) {
      executionArguments.context_category = state.pending_turn_context_category;
    }

    if (!tool) {
      observation = { success: false, error: `Tool "${action.tool}" not found.` };
      errorMessage = String(observation.error);
    } else {
      try {
        observation = (await tool.execute(executionArguments)) as Record<string, unknown>;
      } catch (error) {
        errorMessage = (error as Error).message;
        observation = { success: false, error: errorMessage };
      }
    }

    const processedPendingTurn =
      action.tool === "profile_tool" &&
      (action.arguments as any).operation === "process_pending_user_turn";
    const toolSucceeded = (observation as any)?.success !== false && !errorMessage;
    if (processedPendingTurn && toolSucceeded) {
      state.pending_turn_id = undefined;
      state.pending_turn_context_category = undefined;
    }

    const after = checkProfileCompleteness(userId);
    const event: AgentTraceEvent = {
      step: stepNumber,
      timestamp: new Date().toISOString(),
      action,
      selection_source: selected.selection_source,
      tool: action.tool,
      tool_arguments: executionArguments,
      observation,
      completeness_change: {
        previous_unresolved: before.unresolved_categories,
        current_unresolved: after.unresolved_categories,
      },
      error: errorMessage,
      is_fallback: selected.selection_source === "controller_fallback",
    };
    state.trace.push(event);
    state.step_count++;
    stepsTaken++;

    if (!toolSucceeded) {
      state.status = "error";
      state.stop_reason = errorMessage || String((observation as any)?.error || "Tool execution failed.");
      break;
    }

    if (after.complete) {
      continue;
    }
  }

  return state;
}

export async function runAgentLoop(
  userId: string,
  options?: { maxStepsThisTurn?: number; mockAction?: AgentAction }
): Promise<AgentState> {
  // Serialize loop executions per user. Two simultaneous /run requests used to race and
  // both append the same question before either observed waiting_for_user.
  const previous = agentRunQueue.get(userId);
  const task = (previous ? previous.catch(() => getOrCreateAgentState(userId)) : Promise.resolve(getOrCreateAgentState(userId)))
    .then(() => runAgentLoopInternal(userId, options));
  agentRunQueue.set(userId, task);
  try {
    return await task;
  } finally {
    if (agentRunQueue.get(userId) === task) agentRunQueue.delete(userId);
  }
}

export async function handleAgentUserTurn(userId: string, userText: string): Promise<AgentState> {
  const state = getOrCreateAgentState(userId);
  const text = userText.trim();
  if (!text) throw new Error("Follow-up answer cannot be empty.");
  const turn = addUserTurn(userId, "follow_up", text);
  state.pending_turn_id = turn.turn_id;
  state.pending_turn_context_category =
    state.last_asked_category ||
    inferQuestionCategory(
      state.last_question || "",
      checkProfileCompleteness(userId).unresolved_categories
    );
  state.status = "running";
  return runAgentLoop(userId);
}

/**
 * Executes the required job_retrieval_tool as an explicit Action -> Observation step.
 * With a live key, Gemini selects the tool action; otherwise a labelled controller fallback is used.
 */
export async function runJobRetrievalAgentStep(userId: string): Promise<{
  retrieval: RetrievalResult;
  trace_event: AgentTraceEvent;
}> {
  const confirmed = getConfirmedProfile(userId);
  if (!confirmed) throw new Error("Profile must be confirmed before job retrieval.");
  const state = getOrCreateAgentState(userId);
  const config = getServerConfig();
  let action: AgentAction;
  let selection_source: "model" | "controller_fallback" = "controller_fallback";

  if (config.GEMINI_API_KEY && config.GEMINI_API_KEY !== "YOUR_GEMINI_API_KEY") {
    try {
      const ai = getGeminiClient();
      const response: any = await withTimeout(
        ai.models.generateContent({
          model: config.GEMINI_GENERATION_MODEL,
          contents: `The confirmed profile for user_id ${userId} is ready for job matching. Select the registered job retrieval tool as the next Action.`,
          config: {
            systemInstruction: `You are the job-retrieval stage of an evidence-grounded CV agent. Return one Action only. The only valid next action is {"type":"tool_call","tool":"job_retrieval_tool","arguments":{"userId":"${userId}"}}.`,
            responseMimeType: "application/json",
            responseSchema: AGENT_ACTION_RESPONSE_SCHEMA,
          },
        }),
        8000,
        "Job retrieval action selection"
      );
      const text = response.text?.trim();
      if (text) {
        const parsed = parseModelActionPayload(JSON.parse(text));
        if (
          parsed &&
          parsed.type === "tool_call" &&
          parsed.tool === "job_retrieval_tool"
        ) {
          action = {
            ...parsed,
            arguments: { userId },
          };
          selection_source = "model";
        } else {
          throw new Error("Model did not select job_retrieval_tool.");
        }
      } else {
        throw new Error("Empty model Action.");
      }
    } catch {
      action = { type: "tool_call", tool: "job_retrieval_tool", arguments: { userId } };
    }
  } else {
    action = { type: "tool_call", tool: "job_retrieval_tool", arguments: { userId } };
  }

  const validated = AgentActionSchema.parse(action);
  if (validated.type !== "tool_call" || validated.tool !== "job_retrieval_tool") {
    throw new Error("Invalid retrieval Action.");
  }
  const tool = getAgentTool("job_retrieval_tool");
  if (!tool) throw new Error("job_retrieval_tool is not registered.");
  const observation = (await tool.execute({ userId })) as any;
  if (!observation?.success || !observation?.retrieval) {
    throw new Error(observation?.error || "Job retrieval failed.");
  }

  const event: AgentTraceEvent = {
    step: state.step_count + 1,
    timestamp: new Date().toISOString(),
    action: validated,
    selection_source,
    tool: "job_retrieval_tool",
    tool_arguments: { userId },
    observation,
    is_fallback: selection_source === "controller_fallback",
  };
  state.trace.push(event);
  state.step_count++;
  return { retrieval: observation.retrieval as RetrievalResult, trace_event: event };
}
