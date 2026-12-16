import { z } from "zod";
import { ProfileCompletenessReport, ProfileDraft, type ProfileCategory } from "./profile.ts";

/**
 * Discriminator: AgentAction
 * Stricly limited to tool_call, ask_user, and final_answer.
 */
export const AgentToolCallActionSchema = z
  .object({
    type: z.literal("tool_call"),
    tool: z.string().min(1),
    arguments: z.record(z.string(), z.unknown()),
  })
  .strict();

export type AgentToolCallAction = z.infer<typeof AgentToolCallActionSchema>;

export const AgentAskUserActionSchema = z
  .object({
    type: z.literal("ask_user"),
    question: z.string().min(1),
  })
  .strict();

export type AgentAskUserAction = z.infer<typeof AgentAskUserActionSchema>;

export const AgentFinalAnswerActionSchema = z
  .object({
    type: z.literal("final_answer"),
    message: z.string().min(1),
  })
  .strict();

export type AgentFinalAnswerAction = z.infer<typeof AgentFinalAnswerActionSchema>;

export const AgentActionSchema = z.discriminatedUnion("type", [
  AgentToolCallActionSchema,
  AgentAskUserActionSchema,
  AgentFinalAnswerActionSchema,
]);

export type AgentAction = z.infer<typeof AgentActionSchema>;

/**
 * Step trace event recorded during autonomous or user-interactive execution.
 */
export interface AgentTraceEvent {
  step: number;
  timestamp: string;
  action: AgentAction;
  selection_source?: "model" | "controller_fallback";
  tool?: string;
  tool_arguments?: Record<string, unknown>;
  observation?: Record<string, unknown>;
  completeness_change?: {
    previous_unresolved: string[];
    current_unresolved: string[];
  };
  error?: string;
  is_fallback?: boolean;
}

/**
 * Overall agent state.
 */
export type AgentStatus =
  | "idle"
  | "running"
  | "waiting_for_user"
  | "completed"
  | "step_limit_reached"
  | "error";

export interface AgentState {
  user_id: string;
  step_count: number;
  max_steps: number;
  trace: AgentTraceEvent[];
  status: AgentStatus;
  last_question?: string;
  last_asked_category?: ProfileCategory;
  stop_reason?: string;
  pending_turn_id?: string;
  pending_turn_context_category?: ProfileCategory;
}

/**
 * Output observation from the profile tool.
 */
export interface ProfileToolObservation {
  success: boolean;
  operation: string;
  result?: unknown;
  error?: string;
  draft?: ProfileDraft;
  completeness: ProfileCompletenessReport;
  unresolved_categories: string[];
}
