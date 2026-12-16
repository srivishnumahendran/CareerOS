import { z } from "zod";

/**
 * Environment configuration schema validated with Zod.
 * Enforces runtime model configuration defaults and network port settings.
 */
export const EnvConfigSchema = z.object({
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_GENERATION_MODEL: z.string().default("gemini-3.5-flash-lite"),
  GEMINI_EMBEDDING_MODEL: z.string().default("gemini-embedding-2"),
  PORT: z.coerce.number().default(3000),
  APP_URL: z.string().default("http://localhost:3000"),
});

export type EnvConfig = z.infer<typeof EnvConfigSchema>;

/**
 * Health response contract for the server API runtime status.
 */
export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  version: z.string(),
  models: z.object({
    generation: z.string(),
    embedding: z.string(),
  }),
  apiKeyConfigured: z.boolean(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/**
 * Job record schema representing an individual posting from data/jobs.jsonl.
 * Validates only actual fields present in the source dataset without adding
 * inferred fields (such as company, requirements, skills, or responsibilities).
 */
export const JobRecordSchema = z
  .object({
    document_id: z.string().min(1),
    title: z.string().min(1),
    location: z.string().min(1),
    job_type: z.string().min(1).nullable(),
    salary: z.string().min(1).nullable(),
    benefits: z.array(z.string()),
    description: z.string().min(1),
  })
  .strict();

export type JobRecord = z.infer<typeof JobRecordSchema>;
