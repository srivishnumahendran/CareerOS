import { z } from "zod";

export const RetrievedJobSchema = z
  .object({
    rank: z.number().int().min(1).max(3),
    document_id: z.string().min(1),
    title: z.string().min(1),
    location: z.string().min(1),
    job_type: z.string().nullable(),
    similarity_score: z.number(),
    supporting_excerpt: z.string().min(1),
  })
  .strict();

export type RetrievedJob = z.infer<typeof RetrievedJobSchema>;

export const RetrievalResultSchema = z
  .object({
    query_text: z.string().min(1),
    model_used: z.string().min(1),
    embedding_backend: z.enum(["gemini_embedding", "offline_test_fallback"]),
    retrieved_jobs: z.array(RetrievedJobSchema).length(3),
    total_jobs_evaluated: z.number().int().min(1),
  })
  .strict();

export type RetrievalResult = z.infer<typeof RetrievalResultSchema>;
