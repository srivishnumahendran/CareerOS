import { GoogleGenAI, Type } from "@google/genai";
import { getServerConfig } from "../server/config.ts";
import { getGeminiClient } from "./gemini.ts";
import { PROFILE_EXTRACTION_SYSTEM_INSTRUCTION } from "../prompts/profileExtractionPrompt.ts";
import {
  ProposedProfileExtractionSchema,
  type ProposedProfileExtraction,
} from "../types/extraction.ts";
import {
  type ProfileDraft,
  type ProfileCompletenessReport,
  type UserTurn,
} from "../types/profile.ts";
import {
  createUserSession,
  getUserSession,
  addUserTurn,
  applyExtractedFacts,
  calculateProfileCompleteness,
} from "./profileService.ts";

/**
 * Structured output responseSchema definition for Gemini.
 */
export const GEMINI_EXTRACTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    contact_details: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        email: { type: Type.STRING },
        phone: { type: Type.STRING },
        location: { type: Type.STRING },
        links: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
    },
    education: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          qualification: { type: Type.STRING },
          institution: { type: Type.STRING },
          location: { type: Type.STRING },
          dates: { type: Type.STRING },
          details: { type: Type.STRING },
        },
        required: ["qualification", "institution"],
      },
    },
    skills: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
        },
        required: ["name"],
      },
    },
    experience: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          role: { type: Type.STRING },
          organisation: { type: Type.STRING },
          type: { type: Type.STRING },
          dates: { type: Type.STRING },
          description: { type: Type.STRING },
        },
        required: ["role", "organisation", "description"],
      },
    },
    projects: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          context: { type: Type.STRING },
          description: { type: Type.STRING },
          technologies: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ["title", "description"],
      },
    },
    achievements: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          context: { type: Type.STRING },
        },
        required: ["title"],
      },
    },
    job_goal: {
      type: Type.OBJECT,
      properties: {
        primary_goal: { type: Type.STRING },
        supporting_preferences: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
    },
    confirmed_absence: {
      type: Type.ARRAY,
      items: {
        type: Type.STRING,
      },
    },
  },
};

export interface ExtractionClientInterface {
  models: {
    generateContent: (args: any) => Promise<{ text?: string }>;
  };
}

/**
 * Extracts proposed profile facts from a raw user introduction text using Gemini.
 * Validates the raw response against the strict Zod ProposedProfileExtractionSchema.
 * Allows dependency injection of a mock model client for deterministic testing.
 */
export async function extractProfileFacts(
  rawIntroduction: string,
  options?: {
    client?: ExtractionClientInterface;
    model?: string;
  }
): Promise<ProposedProfileExtraction> {
  if (!rawIntroduction || rawIntroduction.trim().length === 0) {
    throw new Error("Introduction text must not be empty.");
  }

  const client = options?.client ?? getGeminiClient();
  const config = getServerConfig();
  const modelName = options?.model ?? config.GEMINI_GENERATION_MODEL;

  const response = await client.models.generateContent({
    model: modelName,
    contents: rawIntroduction,
    config: {
      systemInstruction: PROFILE_EXTRACTION_SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: GEMINI_EXTRACTION_RESPONSE_SCHEMA,
    },
  });

  const responseText = response.text;
  if (!responseText || responseText.trim().length === 0) {
    throw new Error("Gemini returned an empty extraction response.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(responseText.trim());
  } catch (err) {
    throw new Error(
      `Failed to parse Gemini extraction response as JSON: ${(err as Error).message}`
    );
  }

  const validationResult = ProposedProfileExtractionSchema.safeParse(parsedJson);
  if (!validationResult.success) {
    const errorIssues = validationResult.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(
      `Model extraction output failed schema validation: ${errorIssues}`
    );
  }

  return validationResult.data;
}

/**
 * Orchestrates the full introduction extraction workflow:
 * 1. Resolves or creates user profile session.
 * 2. Saves raw introduction as a UserTurn (type: 'introduction') BEFORE calling Gemini.
 * 3. Calls extractProfileFacts.
 * 4. Applies validated facts to ProfileDraft using the introduction turn as provenance.
 * 5. Returns updated draft, completeness report, extraction facts, and user turn.
 */
export async function processIntroductionExtraction(
  rawIntroduction: string,
  userId?: string,
  options?: {
    client?: ExtractionClientInterface;
    model?: string;
  }
): Promise<{
  userId: string;
  turn: UserTurn;
  draft: ProfileDraft;
  extraction: ProposedProfileExtraction;
  report: ProfileCompletenessReport;
}> {
  let targetUserId = userId;
  if (!targetUserId || !getUserSession(targetUserId)) {
    const newSession = createUserSession();
    targetUserId = newSession.user_id;
  }

  // Preserve raw introduction as UserTurn FIRST
  const turn = addUserTurn(targetUserId, "introduction", rawIntroduction);

  // Extract facts via Gemini
  const extraction = await extractProfileFacts(rawIntroduction, options);

  // Apply extracted facts to ProfileDraft using turn_id as provenance
  const draft = applyExtractedFacts(targetUserId, turn.turn_id, extraction);

  // Calculate completeness
  const report = calculateProfileCompleteness(draft);

  return {
    userId: targetUserId,
    turn,
    draft,
    extraction,
    report,
  };
}
