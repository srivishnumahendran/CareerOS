import { GoogleGenAI } from "@google/genai";
import { getServerConfig } from "../server/config.ts";

/**
 * Lazy-initialized GoogleGenAI client.
 * Ensures the server does not crash on startup if GEMINI_API_KEY is not yet configured.
 */
let aiClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (!aiClient) {
    const config = getServerConfig();
    const apiKey = config.GEMINI_API_KEY;

    if (!apiKey || apiKey === "YOUR_GEMINI_API_KEY") {
      throw new Error(
        "GEMINI_API_KEY environment variable is missing or unconfigured. Please configure it in your environment or AI Studio Secrets."
      );
    }

    aiClient = new GoogleGenAI({ apiKey });
  }

  return aiClient;
}

/**
 * Service skeleton for future milestones (Profile extraction, RAG embeddings, CV generation).
 * Functionality will be implemented in future milestones.
 */
export const GeminiService = {
  getClient: getGeminiClient,
};
