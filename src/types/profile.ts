import { z } from "zod";

/**
 * User profile categories required by the Evidence-Based AI CV Builder.
 */
export const PROFILE_CATEGORIES = [
  "contact_details",
  "education",
  "skills",
  "experience",
  "projects",
  "achievements",
  "job_goal",
] as const;

export type ProfileCategory = (typeof PROFILE_CATEGORIES)[number];

/**
 * Categories eligible for confirmed_none when user explicitly confirms absence.
 * Contact details and Job goal cannot be confirmed_none.
 */
export const ELIGIBLE_CONFIRMED_NONE_CATEGORIES = [
  "education",
  "skills",
  "experience",
  "projects",
  "achievements",
] as const;

export type EligibleConfirmedNoneCategory =
  (typeof ELIGIBLE_CONFIRMED_NONE_CATEGORIES)[number];

/**
 * Section status enum modeling unknown vs provided vs confirmed_none.
 * - unknown: Not yet established whether user has this information.
 * - provided: Factual items or data provided.
 * - confirmed_none: User explicitly confirmed absence backed by a source turn.
 */
export const SectionStatusSchema = z.enum(["unknown", "provided", "confirmed_none"]);
export type SectionStatus = z.infer<typeof SectionStatusSchema>;

/**
 * User Turn schema representing user inputs (introduction, follow-up, correction).
 */
export const TurnTypeSchema = z.enum(["introduction", "follow_up", "correction"]);
export type TurnType = z.infer<typeof TurnTypeSchema>;

export const UserTurnSchema = z
  .object({
    turn_id: z.string().min(1),
    user_id: z.string().min(1),
    turn_type: TurnTypeSchema,
    raw_text: z.string().min(1),
    timestamp: z.string().min(1),
  })
  .strict();

export type UserTurn = z.infer<typeof UserTurnSchema>;

/**
 * Provenance base tracking source user turns.
 */
export const FactProvenanceSchema = z
  .object({
    source_turn_ids: z.array(z.string().min(1)).min(1),
  })
  .strict();

export type FactProvenance = z.infer<typeof FactProvenanceSchema>;

/**
 * Contact details data and section schemas.
 * Supports partial contact details preservation across multi-turn intake.
 */
export const ContactDetailsDataSchema = z
  .object({
    fact_id: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    email: z.string().email().optional(),
    phone: z.string().optional(),
    location: z.string().optional(),
    links: z.array(z.string()).optional(),
  })
  .strict();

export type ContactDetailsData = z.infer<typeof ContactDetailsDataSchema>;

export const ContactDetailsSectionSchema = z
  .object({
    status: z.enum(["unknown", "provided"]),
    fact_id: z.string().min(1).optional(),
    data: ContactDetailsDataSchema.optional(),
    source_turn_ids: z.array(z.string().min(1)).default([]),
  })
  .strict();

export type ContactDetailsSection = z.infer<typeof ContactDetailsSectionSchema>;

/**
 * Education fact item and section schemas.
 */
export const EducationFactSchema = z
  .object({
    fact_id: z.string().min(1),
    qualification: z.string().min(1),
    institution: z.string().min(1),
    location: z.string().optional(),
    dates: z.string().optional(),
    details: z.string().optional(),
    source_turn_ids: z.array(z.string().min(1)).min(1),
  })
  .strict();

export type EducationFact = z.infer<typeof EducationFactSchema>;

export const EducationSectionSchema = z
  .object({
    status: SectionStatusSchema,
    items: z.array(EducationFactSchema),
    confirmed_none_turn_id: z.string().optional(),
  })
  .strict();

export type EducationSection = z.infer<typeof EducationSectionSchema>;

/**
 * Skill fact item and section schemas.
 */
export const SkillFactSchema = z
  .object({
    fact_id: z.string().min(1),
    name: z.string().min(1),
    source_turn_ids: z.array(z.string().min(1)).min(1),
  })
  .strict();

export type SkillFact = z.infer<typeof SkillFactSchema>;

export const SkillsSectionSchema = z
  .object({
    status: SectionStatusSchema,
    items: z.array(SkillFactSchema),
    confirmed_none_turn_id: z.string().optional(),
  })
  .strict();

export type SkillsSection = z.infer<typeof SkillsSectionSchema>;

/**
 * Experience fact item and section schemas.
 * Supports partial experience facts (e.g. role only or casual retail without invented fields).
 */
export const ExperienceFactDataSchema = z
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
      message: "Experience fact requires at least one meaningful explicit field.",
    }
  );

export type ExperienceFactData = z.infer<typeof ExperienceFactDataSchema>;

export const ExperienceFactSchema = z
  .object({
    fact_id: z.string().min(1),
    role: z.string().min(1).optional(),
    organisation: z.string().min(1).optional(),
    type: z.string().min(1).optional(),
    dates: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    source_turn_ids: z.array(z.string().min(1)).min(1),
  })
  .strict()
  .refine(
    (fact) =>
      Boolean(
        (fact.role && fact.role.trim().length > 0) ||
          (fact.organisation && fact.organisation.trim().length > 0) ||
          (fact.type && fact.type.trim().length > 0) ||
          (fact.dates && fact.dates.trim().length > 0) ||
          (fact.description && fact.description.trim().length > 0)
      ),
    {
      message: "Experience fact requires at least one meaningful explicit field.",
    }
  );

export type ExperienceFact = z.infer<typeof ExperienceFactSchema>;

export const ExperienceSectionSchema = z
  .object({
    status: SectionStatusSchema,
    items: z.array(ExperienceFactSchema),
    confirmed_none_turn_id: z.string().optional(),
  })
  .strict();

export type ExperienceSection = z.infer<typeof ExperienceSectionSchema>;

/**
 * Project fact item and section schemas.
 * Supports partial project facts (e.g. title without invented description or technologies).
 */
export const ProjectFactDataSchema = z
  .object({
    title: z.string().min(1),
    context: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    technologies: z.array(z.string().min(1)).optional(),
  })
  .strict();

export type ProjectFactData = z.infer<typeof ProjectFactDataSchema>;

export const ProjectFactSchema = z
  .object({
    fact_id: z.string().min(1),
    title: z.string().min(1),
    context: z.string().optional(),
    description: z.string().optional(),
    technologies: z.array(z.string()).optional(),
    source_turn_ids: z.array(z.string().min(1)).min(1),
  })
  .strict();

export type ProjectFact = z.infer<typeof ProjectFactSchema>;

export const ProjectsSectionSchema = z
  .object({
    status: SectionStatusSchema,
    items: z.array(ProjectFactSchema),
    confirmed_none_turn_id: z.string().optional(),
  })
  .strict();

export type ProjectsSection = z.infer<typeof ProjectsSectionSchema>;

/**
 * Achievement fact item and section schemas.
 */
export const AchievementFactSchema = z
  .object({
    fact_id: z.string().min(1),
    title: z.string().min(1),
    context: z.string().optional(),
    source_turn_ids: z.array(z.string().min(1)).min(1),
  })
  .strict();

export type AchievementFact = z.infer<typeof AchievementFactSchema>;

export const AchievementsSectionSchema = z
  .object({
    status: SectionStatusSchema,
    items: z.array(AchievementFactSchema),
    confirmed_none_turn_id: z.string().optional(),
  })
  .strict();

export type AchievementsSection = z.infer<typeof AchievementsSectionSchema>;

/**
 * Job goal data and section schemas.
 * Supports partial job-goal preservation (e.g. supporting_preferences before primary_goal).
 */
export const JobGoalDataSchema = z
  .object({
    fact_id: z.string().min(1).optional(),
    primary_goal: z.string().min(1).optional(),
    supporting_preferences: z.array(z.string()).optional(),
  })
  .strict();

export type JobGoalData = z.infer<typeof JobGoalDataSchema>;

export const JobGoalSectionSchema = z
  .object({
    status: z.enum(["unknown", "provided"]),
    fact_id: z.string().min(1).optional(),
    data: JobGoalDataSchema.optional(),
    source_turn_ids: z.array(z.string().min(1)).default([]),
  })
  .strict();

export type JobGoalSection = z.infer<typeof JobGoalSectionSchema>;

/**
 * Complete Profile Draft schema.
 */
export const ProfileDraftSchema = z
  .object({
    user_id: z.string().min(1),
    created_at: z.string().min(1),
    updated_at: z.string().min(1),
    contact_details: ContactDetailsSectionSchema,
    education: EducationSectionSchema,
    skills: SkillsSectionSchema,
    experience: ExperienceSectionSchema,
    projects: ProjectsSectionSchema,
    achievements: AchievementsSectionSchema,
    job_goal: JobGoalSectionSchema,
  })
  .strict();

export type ProfileDraft = z.infer<typeof ProfileDraftSchema>;

/**
 * Confirmed Profile schema with deterministic profile hash.
 */
export const ConfirmedProfileSchema = z
  .object({
    user_id: z.string().min(1),
    confirmed_at: z.string().min(1),
    profile_hash: z.string().length(64), // SHA-256 hex length
    contact_details: ContactDetailsSectionSchema,
    education: EducationSectionSchema,
    skills: SkillsSectionSchema,
    experience: ExperienceSectionSchema,
    projects: ProjectsSectionSchema,
    achievements: AchievementsSectionSchema,
    job_goal: JobGoalSectionSchema,
  })
  .strict();

export type ConfirmedProfile = z.infer<typeof ConfirmedProfileSchema>;

/**
 * Category completeness structure and Profile Completeness Report.
 */
export const CategoryCompletenessSchema = z
  .object({
    resolved: z.boolean(),
    status: SectionStatusSchema,
    reason: z.string().optional(),
  })
  .strict();

export type CategoryCompleteness = z.infer<typeof CategoryCompletenessSchema>;

export const ProfileCompletenessReportSchema = z
  .object({
    complete: z.boolean(),
    categories: z.record(z.string(), CategoryCompletenessSchema),
    unresolved_categories: z.array(z.string()),
    reasons: z.record(z.string(), z.string().optional()),
  })
  .strict();

export type ProfileCompletenessReport = z.infer<
  typeof ProfileCompletenessReportSchema
>;

/**
 * User Profile Session schema representing isolated in-memory session.
 */
export const UserProfileSessionSchema = z
  .object({
    user_id: z.string().min(1),
    turns: z.array(UserTurnSchema),
    draft: ProfileDraftSchema,
    confirmed_profile: ConfirmedProfileSchema.nullable(),
    is_locked: z.boolean(),
    initial_profile_review_accepted: z.boolean().default(false),
  })
  .strict();

export type UserProfileSession = z.infer<typeof UserProfileSessionSchema>;
