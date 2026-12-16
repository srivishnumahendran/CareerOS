import { z } from "zod";
import { AgentTool } from "./types.ts";
import { getConfirmedProfile } from "../services/profileService.ts";
import { retrieveTopJobsForProfile } from "../services/retrievalService.ts";
import { RetrievalResult } from "../types/retrieval.ts";

export const JobRetrievalToolInputSchema = z
  .object({
    userId: z.string().min(1),
  })
  .strict();

export type JobRetrievalToolInput = z.infer<typeof JobRetrievalToolInputSchema>;

export interface JobRetrievalToolObservation {
  success: boolean;
  error?: string;
  retrieval?: RetrievalResult;
}

export const jobRetrievalTool: AgentTool<
  JobRetrievalToolInput,
  JobRetrievalToolObservation
> = {
  name: "job_retrieval_tool",
  description:
    "Retrieves the top three relevant jobs from data/jobs.jsonl for a confirmed candidate profile using semantic similarity embeddings.",
  parametersSchema: JobRetrievalToolInputSchema,
  execute: async (input: JobRetrievalToolInput): Promise<JobRetrievalToolObservation> => {
    const confirmedProfile = getConfirmedProfile(input.userId);
    if (!confirmedProfile) {
      return {
        success: false,
        error:
          "Candidate profile is not confirmed. Job retrieval is strictly permitted only after profile confirmation.",
      };
    }

    try {
      const retrieval = await retrieveTopJobsForProfile(confirmedProfile);
      return {
        success: true,
        retrieval,
      };
    } catch (err) {
      return {
        success: false,
        error: (err as Error).message,
      };
    }
  },
};
