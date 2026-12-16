import dotenv from "dotenv";
import { EnvConfigSchema, type EnvConfig } from "../types/schemas.ts";

dotenv.config();

let cachedConfig: EnvConfig | null = null;

export function getServerConfig(): EnvConfig {
  if (!cachedConfig) {
    const parsed = EnvConfigSchema.safeParse(process.env);
    if (!parsed.success) {
      console.warn("Environment configuration warning:", parsed.error.format());
    }
    cachedConfig = parsed.success
      ? parsed.data
      : {
          GEMINI_API_KEY: process.env.GEMINI_API_KEY,
          GEMINI_GENERATION_MODEL: process.env.GEMINI_GENERATION_MODEL || "gemini-3.5-flash-lite",
          GEMINI_EMBEDDING_MODEL: process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-2",
          PORT: process.env.PORT ? parseInt(process.env.PORT, 10) : 3000,
          APP_URL: process.env.APP_URL || "http://localhost:3000",
        };
  }
  return cachedConfig;
}
