import { z } from "zod";

export const CVSectionIdSchema = z.enum([
  "summary",
  "skills",
  "experience",
  "projects",
  "education",
  "achievements",
]);
export type CVSectionId = z.infer<typeof CVSectionIdSchema>;

export const CVContactInfoSchema = z.object({
  name: z.string().min(1),
  email: z.string().min(1),
  phone: z.string().optional(),
  location: z.string().optional(),
  links: z.array(z.string()).optional(),
  fact_id: z.string().min(1),
});
export type CVContactInfo = z.infer<typeof CVContactInfoSchema>;

export const CVEducationItemSchema = z.object({
  qualification: z.string().min(1),
  institution: z.string().min(1),
  details: z.string().optional(),
  dates: z.string().optional(),
  fact_id: z.string().min(1),
});
export type CVEducationItem = z.infer<typeof CVEducationItemSchema>;

export const CVSkillItemSchema = z.object({
  name: z.string().min(1),
  fact_id: z.string().min(1),
  is_matched: z.boolean().optional(),
});
export type CVSkillItem = z.infer<typeof CVSkillItemSchema>;

export const CVBulletSchema = z.object({
  text: z.string().min(1),
  source_fact_ids: z.array(z.string().min(1)).min(1),
});
export type CVBullet = z.infer<typeof CVBulletSchema>;

export const CVExperienceItemSchema = z.object({
  role: z.string().optional(),
  organisation: z.string().optional(),
  type: z.string().optional(),
  dates: z.string().optional(),
  bullets: z.array(CVBulletSchema),
  fact_id: z.string().min(1),
});
export type CVExperienceItem = z.infer<typeof CVExperienceItemSchema>;

export const CVProjectItemSchema = z.object({
  title: z.string().min(1),
  context: z.string().optional(),
  description: z.string().optional(),
  technologies: z.array(z.string()).optional(),
  fact_id: z.string().min(1),
  description_source_fact_ids: z.array(z.string().min(1)).optional(),
});
export type CVProjectItem = z.infer<typeof CVProjectItemSchema>;

export const CVAchievementItemSchema = z.object({
  title: z.string().min(1),
  context: z.string().optional(),
  fact_id: z.string().min(1),
});
export type CVAchievementItem = z.infer<typeof CVAchievementItemSchema>;

export const GeneratedCVDocumentSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1),
  profile_hash: z.string().length(64),
  job_document_id: z.string().min(1),
  job_title: z.string().min(1),
  target_role: z.string().min(1),
  generated_at: z.string().min(1),
  summary: z.string().min(1),
  summary_fact_ids: z.array(z.string().min(1)).min(1),
  contact: CVContactInfoSchema,
  education: z.array(CVEducationItemSchema),
  skills: z.array(CVSkillItemSchema),
  experience: z.array(CVExperienceItemSchema),
  projects: z.array(CVProjectItemSchema),
  achievements: z.array(CVAchievementItemSchema),
  section_order: z.array(CVSectionIdSchema).min(1),
  section_headings: z.record(z.string(), z.string()).optional(),
  provenance_index: z.record(
    z.string(),
    z.object({
      category: z.string(),
      summary: z.string(),
    })
  ),
});
export type GeneratedCVDocument = z.infer<typeof GeneratedCVDocumentSchema>;

export interface CVAuditFinding {
  section: string;
  claim_text: string;
  source_fact_ids: string[];
  status: "grounded" | "ungrounded" | "suspicious";
  reason?: string;
}

export interface CVAuditResult {
  audit_passed: boolean;
  valid: boolean;
  semantic_check_performed: boolean;
  total_claims: number;
  grounded_claims: number;
  ungrounded_claims: number;
  errors: string[];
  warnings: string[];
  findings: CVAuditFinding[];
  claim_details: CVAuditFinding[];
}
