import { z } from "zod";

export const MatchedSkillSchema = z
  .object({
    candidate_fact: z.string().min(1),
    source_fact_ids: z.array(z.string().min(1)).min(1),
    job_requirement: z.string().min(1),
    job_excerpt: z.string().min(1),
  })
  .strict();

export type MatchedSkill = z.infer<typeof MatchedSkillSchema>;

export const MissingRequirementSchema = z
  .object({
    requirement: z.string().min(1),
    job_excerpt: z.string().min(1),
  })
  .strict();

export type MissingRequirement = z.infer<typeof MissingRequirementSchema>;

export const JobAnalysisResultSchema = z
  .object({
    document_id: z.string().min(1),
    job_title: z.string().min(1),
    matched_skills: z.array(MatchedSkillSchema),
    missing_requirements: z.array(MissingRequirementSchema),
  })
  .strict();

export type JobAnalysisResult = z.infer<typeof JobAnalysisResultSchema>;
