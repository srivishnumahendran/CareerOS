import { z } from "zod";

/**
 * Extraction schemas for model-output profile extraction.
 *
 * CRITICAL SAFETY DIRECTIVE:
 * The model output is a PROPOSED EXTRACTION, NOT trusted application state.
 * Under NO circumstances is the model permitted to generate:
 * - user_id
 * - turn_id
 * - fact_id
 * - source_turn_ids
 * - confirmed_at
 * - profile_hash
 *
 * All identifiers and provenance are strictly server- and application-controlled.
 * All schemas here are `.strict()` to immediately reject any model hallucinations
 * attempting to inject identity or provenance fields.
 */

export const ExtractedContactDetailsSchema = z
  .object({
    name: z.string().min(1).optional(),
    email: z.string().email().optional(),
    phone: z.string().min(1).optional(),
    location: z.string().min(1).optional(),
    links: z.array(z.string().min(1)).optional(),
  })
  .strict();

export type ExtractedContactDetails = z.infer<typeof ExtractedContactDetailsSchema>;

export const ExtractedEducationItemSchema = z
  .object({
    qualification: z.string().min(1),
    institution: z.string().min(1),
    location: z.string().min(1).optional(),
    dates: z.string().min(1).optional(),
    details: z.string().min(1).optional(),
  })
  .strict();

export type ExtractedEducationItem = z.infer<typeof ExtractedEducationItemSchema>;

export const ExtractedSkillItemSchema = z
  .object({
    name: z.string().min(1),
  })
  .strict();

export type ExtractedSkillItem = z.infer<typeof ExtractedSkillItemSchema>;

export const ExtractedExperienceItemSchema = z
  .object({
    role: z.string().min(1).optional(),
    organisation: z.string().min(1).optional(),
    type: z.string().min(1).optional(),
    dates: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
  })
  .strict()
  .refine(
    (data) =>
      Boolean(
        (data.role && data.role.trim().length > 0) ||
          (data.organisation && data.organisation.trim().length > 0) ||
          (data.type && data.type.trim().length > 0) ||
          (data.dates && data.dates.trim().length > 0) ||
          (data.description && data.description.trim().length > 0)
      ),
    {
      message: "Extracted experience item requires at least one meaningful explicit field.",
    }
  );

export type ExtractedExperienceItem = z.infer<typeof ExtractedExperienceItemSchema>;

export const ExtractedProjectItemSchema = z
  .object({
    title: z.string().min(1),
    context: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    technologies: z.array(z.string().min(1)).optional(),
  })
  .strict();

export type ExtractedProjectItem = z.infer<typeof ExtractedProjectItemSchema>;

export const ExtractedAchievementItemSchema = z
  .object({
    title: z.string().min(1),
    context: z.string().min(1).optional(),
  })
  .strict();

export type ExtractedAchievementItem = z.infer<typeof ExtractedAchievementItemSchema>;

export const ExtractedJobGoalSchema = z
  .object({
    primary_goal: z.string().min(1).optional(),
    supporting_preferences: z.array(z.string().min(1)).optional(),
  })
  .strict();

export type ExtractedJobGoal = z.infer<typeof ExtractedJobGoalSchema>;

/**
 * Eligible categories that can be proposed as confirmed_none when the user
 * explicitly declared absence (e.g., "I have no work experience").
 * Contact details and Job goal can NEVER be confirmed_none.
 */
export const ExtractedConfirmedAbsenceCategorySchema = z.enum([
  "education",
  "skills",
  "experience",
  "projects",
  "achievements",
]);

export type ExtractedConfirmedAbsenceCategory = z.infer<
  typeof ExtractedConfirmedAbsenceCategorySchema
>;

/**
 * Top-level proposed extraction schema returned by Gemini.
 * Strictly prohibits server identifiers.
 */
export const ProposedProfileExtractionSchema = z
  .object({
    contact_details: ExtractedContactDetailsSchema.optional(),
    education: z.array(ExtractedEducationItemSchema).optional(),
    skills: z.array(ExtractedSkillItemSchema).optional(),
    experience: z.array(ExtractedExperienceItemSchema).optional(),
    projects: z.array(ExtractedProjectItemSchema).optional(),
    achievements: z.array(ExtractedAchievementItemSchema).optional(),
    job_goal: ExtractedJobGoalSchema.optional(),
    confirmed_absence: z.array(ExtractedConfirmedAbsenceCategorySchema).optional(),
  })
  .strict();

export type ProposedProfileExtraction = z.infer<
  typeof ProposedProfileExtractionSchema
>;
