/**
 * Preloaded by `npm test`. The automated suite must be deterministic and must never spend
 * money: clear the Gemini key (an empty value also stops dotenv from loading one from a local
 * .env) unless someone deliberately opts in with LIVE_AI_TESTS=1.
 */
if (process.env.LIVE_AI_TESTS !== "1") {
  process.env.GEMINI_API_KEY = "";
}
