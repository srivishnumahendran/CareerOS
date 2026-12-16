import { GoogleGenAI } from "@google/genai";
import { getServerConfig } from "../server/config.ts";
import { aiLimits, guardAiCall } from "../server/aiGuard.ts";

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

    // No SDK-level retries (the default when retryOptions is unset): guardAiCall makes at most
    // one counted retry for transient failures. The per-attempt HTTP timeout is bounded too.
    const client = new GoogleGenAI({ apiKey, httpOptions: { timeout: aiLimits().timeoutMs } });
    const models = client.models;
    const generateContent = models.generateContent.bind(models);
    const embedContent = models.embedContent.bind(models);
    // Every provider request passes through the usage guard (kill switch, daily/client limits,
    // concurrency, timeout). Calls rejected by the guard never reach the provider.
    models.generateContent = ((params) => guardAiCall(() => generateContent(params), String(params?.model || ""))) as typeof models.generateContent;
    models.embedContent = ((params) => guardAiCall(() => embedContent(params), String(params?.model || ""))) as typeof models.embedContent;
    aiClient = client;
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
