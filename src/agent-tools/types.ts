import { z } from "zod";

/**
 * Standard agent tool interface
 */
export interface AgentTool<TInput = unknown, TOutput = unknown> {
  name: string;
  description: string;
  parametersSchema: z.ZodType<TInput>;
  execute: (input: TInput) => Promise<TOutput>;
}

/**
 * Tool registry definition for future agent loops
 */
export type AgentToolRegistry = Record<string, AgentTool>;
