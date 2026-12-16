import { z } from "zod";
import { AgentTool } from "./types.ts";
import {
  getUserSession,
  getProfileDraft,
  calculateProfileCompleteness,
  markSectionConfirmedNone,
  applyExtractedFacts,
  addUserTurn,
  addEducationFact,
  addSkillFact,
  addExperienceFact,
  addProjectFact,
  addAchievementFact,
  setContactDetails,
  setJobGoal,
  updateFact,
  removeFact,
} from "../services/profileService.ts";
import {
  EligibleConfirmedNoneCategory,
  ELIGIBLE_CONFIRMED_NONE_CATEGORIES,
  PROFILE_CATEGORIES,
  type ProfileCategory,
} from "../types/profile.ts";
import { ProposedProfileExtractionSchema } from "../types/extraction.ts";
import { ProfileToolObservation } from "../types/agent.ts";
import {
  extractProfileFacts,
  detectConfirmedAbsences,
  enrichExtractionFromFollowUpContext,
} from "../services/profileExtractionService.ts";

export const ProfileToolInputSchema = z
  .object({
    userId: z.string().min(1),
    operation: z.enum([
      "inspect_profile",
      "inspect_completeness",
      "process_pending_user_turn",
      "process_user_turn",
      "apply_follow_up_facts",
      "mark_confirmed_none",
      "safe_correction",
    ]),
    turn_id: z.string().optional(),
    category: z.string().optional(),
    context_category: z.enum(PROFILE_CATEGORIES).optional(),
    follow_up_text: z.string().optional(),
    extraction: ProposedProfileExtractionSchema.optional(),
    correction: z
      .object({
        action: z.enum([
          "mark_none",
          "remove_fact",
          "update_fact",
          "add_fact",
          "update_contact",
          "update_job_goal",
        ]),
        section: z.string(),
        fact_id: z.string().optional(),
        data: z.record(z.string(), z.unknown()).optional(),
        raw_statement: z.string().optional(),
      })
      .optional(),
  })
  .strict();

export type ProfileToolInput = z.infer<typeof ProfileToolInputSchema>;

export const profileTool: AgentTool<ProfileToolInput, ProfileToolObservation> = {
  name: "profile_tool",
  description:
    "Inspects, modifies, and tracks evidence-grounded profile facts, category statuses, and completeness.",
  parametersSchema: ProfileToolInputSchema,
  execute: async (input: ProfileToolInput): Promise<ProfileToolObservation> => {
    const session = getUserSession(input.userId);
    if (!session) {
      return {
        success: false,
        operation: input.operation,
        error: `User session not found for userId: "${input.userId}"`,
        completeness: {
          complete: false,
          categories: {} as any,
          unresolved_categories: [],
          reasons: {},
        },
        unresolved_categories: [],
      };
    }

    try {
      switch (input.operation) {
        case "inspect_profile": {
          const draft = getProfileDraft(input.userId);
          const completeness = calculateProfileCompleteness(draft);
          return {
            success: true,
            operation: "inspect_profile",
            draft,
            completeness,
            unresolved_categories: completeness.unresolved_categories,
            result: {
              contact_details: draft.contact_details,
              job_goal: draft.job_goal,
              education_count: draft.education.items.length,
              skills_count: draft.skills.items.length,
              experience_count: draft.experience.items.length,
              projects_count: draft.projects.items.length,
              achievements_count: draft.achievements.items.length,
              education_status: draft.education.status,
              skills_status: draft.skills.status,
              experience_status: draft.experience.status,
              projects_status: draft.projects.status,
              achievements_status: draft.achievements.status,
            },
          };
        }

        case "inspect_completeness": {
          const draft = getProfileDraft(input.userId);
          const completeness = calculateProfileCompleteness(draft);
          return {
            success: true,
            operation: "inspect_completeness",
            draft,
            completeness,
            unresolved_categories: completeness.unresolved_categories,
            result: {
              complete: completeness.complete,
              unresolved_categories: completeness.unresolved_categories,
              reasons: completeness.reasons,
            },
          };
        }

        case "process_pending_user_turn":
        case "process_user_turn": {
          let turn = input.turn_id
            ? session.turns.find((t) => t.turn_id === input.turn_id)
            : undefined;

          if (!turn) {
            if (session.turns.length > 0) {
              turn = session.turns[session.turns.length - 1];
            }
          }

          if (!turn) {
            throw new Error(`No user turn found for userId: "${input.userId}"`);
          }

          const rawText = turn.raw_text.trim();
          const baseExtraction = await extractProfileFacts(rawText);
          const extraction = enrichExtractionFromFollowUpContext(
            rawText,
            input.context_category as ProfileCategory | undefined,
            baseExtraction
          );
          const detectedAbsences = detectConfirmedAbsences(rawText);
          const allAbsences = new Set<string>([
            ...(extraction.confirmed_absence || []),
            ...detectedAbsences,
          ]);
          extraction.confirmed_absence = Array.from(allAbsences) as any;

          // Apply extracted facts to ProfileDraft
          const draft = applyExtractedFacts(
            input.userId,
            turn.turn_id,
            extraction
          );

          // Contradiction-safe confirmed_none application:
          // If a category already contains confirmed items, do NOT overwrite with confirmed_none
          for (const cat of allAbsences) {
            if (
              ELIGIBLE_CONFIRMED_NONE_CATEGORIES.includes(
                cat as EligibleConfirmedNoneCategory
              )
            ) {
              const currentItems = draft[cat as EligibleConfirmedNoneCategory]?.items;
              if (!currentItems || currentItems.length === 0) {
                markSectionConfirmedNone(
                  input.userId,
                  cat as EligibleConfirmedNoneCategory,
                  turn.turn_id
                );
              }
            }
          }

          const updatedDraft = getProfileDraft(input.userId);
          const completeness = calculateProfileCompleteness(updatedDraft);

          return {
            success: true,
            operation: input.operation,
            draft: updatedDraft,
            completeness,
            unresolved_categories: completeness.unresolved_categories,
            result: {
              turn_id: turn.turn_id,
              context_category: input.context_category,
              applied_extraction: extraction,
              confirmed_absences: Array.from(allAbsences),
              unresolved_categories: completeness.unresolved_categories,
            },
          };
        }

        case "apply_follow_up_facts": {
          if (!input.extraction && !input.follow_up_text) {
            throw new Error(
              "extraction or follow_up_text is required for apply_follow_up_facts"
            );
          }
          let turn = input.turn_id
            ? session.turns.find((t) => t.turn_id === input.turn_id)
            : undefined;
          if (!turn && input.follow_up_text) {
            turn = addUserTurn(
              input.userId,
              "follow_up",
              input.follow_up_text.trim()
            );
          }
          if (!turn && session.turns.length > 0) {
            turn = session.turns[session.turns.length - 1];
          }
          if (!turn) {
            throw new Error("No user turn available to associate facts with");
          }
          const extraction =
            input.extraction || (await extractProfileFacts(turn.raw_text));
          const draft = applyExtractedFacts(
            input.userId,
            turn.turn_id,
            extraction
          );
          const completeness = calculateProfileCompleteness(draft);
          return {
            success: true,
            operation: "apply_follow_up_facts",
            draft,
            completeness,
            unresolved_categories: completeness.unresolved_categories,
            result: {
              turn_id: turn.turn_id,
              added_facts: {
                skills: extraction.skills?.length ?? 0,
                education: extraction.education?.length ?? 0,
                experience: extraction.experience?.length ?? 0,
                projects: extraction.projects?.length ?? 0,
                achievements: extraction.achievements?.length ?? 0,
              },
            },
          };
        }

        case "mark_confirmed_none": {
          if (!input.category) {
            throw new Error("category is required for mark_confirmed_none");
          }
          if (
            !ELIGIBLE_CONFIRMED_NONE_CATEGORIES.includes(
              input.category as EligibleConfirmedNoneCategory
            )
          ) {
            throw new Error(
              `Category "${input.category}" cannot be marked confirmed_none. Only education, skills, experience, projects, achievements are eligible.`
            );
          }
          let turn = input.turn_id
            ? session.turns.find((t) => t.turn_id === input.turn_id)
            : undefined;
          if (!turn && input.follow_up_text) {
            turn = addUserTurn(
              input.userId,
              "follow_up",
              input.follow_up_text.trim()
            );
          }
          if (!turn && session.turns.length > 0) {
            turn = session.turns[session.turns.length - 1];
          }
          if (!turn) {
            const rawStatement = `User explicitly confirmed no ${input.category}`;
            turn = addUserTurn(input.userId, "follow_up", rawStatement);
          }
          markSectionConfirmedNone(
            input.userId,
            input.category as EligibleConfirmedNoneCategory,
            turn.turn_id
          );
          const draft = getProfileDraft(input.userId);
          const completeness = calculateProfileCompleteness(draft);
          return {
            success: true,
            operation: "mark_confirmed_none",
            draft,
            completeness,
            unresolved_categories: completeness.unresolved_categories,
            result: {
              category: input.category,
              status: "confirmed_none",
              turn_id: turn.turn_id,
            },
          };
        }

        case "safe_correction": {
          if (!input.correction) {
            throw new Error("correction object is required for safe_correction");
          }
          const { action, section, fact_id, data, raw_statement } =
            input.correction;
          const turn = addUserTurn(
            input.userId,
            "correction",
            raw_statement?.trim() ||
              `User correction on ${section} (${action})`
          );

          switch (action) {
            case "mark_none": {
              if (
                !ELIGIBLE_CONFIRMED_NONE_CATEGORIES.includes(
                  section as EligibleConfirmedNoneCategory
                )
              ) {
                throw new Error(
                  `Section "${section}" cannot be marked as confirmed_none.`
                );
              }
              markSectionConfirmedNone(
                input.userId,
                section as EligibleConfirmedNoneCategory,
                turn.turn_id
              );
              break;
            }
            case "remove_fact": {
              if (!fact_id) {
                throw new Error("fact_id is required for remove_fact");
              }
              removeFact(
                input.userId,
                section as EligibleConfirmedNoneCategory,
                fact_id,
                turn.turn_id
              );
              break;
            }
            case "update_fact": {
              if (!fact_id || !data) {
                throw new Error("fact_id and data are required for update_fact");
              }
              updateFact(
                input.userId,
                section as EligibleConfirmedNoneCategory,
                fact_id,
                turn.turn_id,
                data
              );
              break;
            }
            case "add_fact": {
              if (!data) {
                throw new Error("data is required for add_fact");
              }
              if (section === "education") {
                addEducationFact(input.userId, [turn.turn_id], data as any);
              } else if (section === "skills") {
                addSkillFact(input.userId, [turn.turn_id], String(data.name));
              } else if (section === "experience") {
                addExperienceFact(input.userId, [turn.turn_id], data as any);
              } else if (section === "projects") {
                addProjectFact(input.userId, [turn.turn_id], data as any);
              } else if (section === "achievements") {
                addAchievementFact(input.userId, [turn.turn_id], data as any);
              } else {
                throw new Error(`Section "${section}" does not support add_fact.`);
              }
              break;
            }
            case "update_contact": {
              setContactDetails(input.userId, [turn.turn_id], (data as any) || {});
              break;
            }
            case "update_job_goal": {
              setJobGoal(input.userId, [turn.turn_id], (data as any) || {});
              break;
            }
          }

          const draft = getProfileDraft(input.userId);
          const completeness = calculateProfileCompleteness(draft);
          return {
            success: true,
            operation: "safe_correction",
            draft,
            completeness,
            unresolved_categories: completeness.unresolved_categories,
            result: { action, section },
          };
        }

        default:
          throw new Error(`Unsupported operation: ${(input as any).operation}`);
      }
    } catch (err) {
      const draft = getProfileDraft(input.userId);
      const completeness = calculateProfileCompleteness(draft);
      return {
        success: false,
        operation: input.operation,
        error: (err as Error).message,
        draft,
        completeness,
        unresolved_categories: completeness.unresolved_categories,
      };
    }
  },
};
