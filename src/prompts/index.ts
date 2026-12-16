/**
 * Prompt templates and system instructions export barrel.
 * Prompts will be added in subsequent milestones.
 */

export * from "./profileExtractionPrompt.ts";
export * from "./cvGenerationPrompt.ts";

export const PROMPT_REGISTRY = {
  PROFILE_EXTRACTION: "profile_extraction_prompt",
  CV_GENERATION: "cv_generation_prompt",
  FOLLOW_UP_QUESTIONING: "follow_up_questioning_placeholder",
  CV_TAILORING: "cv_tailoring_placeholder",
} as const;
