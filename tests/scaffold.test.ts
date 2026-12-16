import { test } from "node:test";
import assert from "node:assert/strict";
import { EnvConfigSchema, HealthResponseSchema } from "../src/types/schemas.ts";
import { getServerConfig } from "../src/server/config.ts";

test("EnvConfigSchema parses defaults safely", () => {
  const parsed = EnvConfigSchema.parse({});
  assert.equal(parsed.GEMINI_GENERATION_MODEL, "gemini-3.5-flash-lite");
  assert.equal(parsed.GEMINI_EMBEDDING_MODEL, "gemini-embedding-2");
  assert.equal(parsed.PORT, 3000);
  assert.equal(parsed.APP_URL, "http://localhost:3000");
});

test("EnvConfigSchema validates explicit overrides and port coercion", () => {
  const parsed = EnvConfigSchema.parse({
    PORT: "4000",
    GEMINI_GENERATION_MODEL: "gemini-3.5-flash-lite",
    GEMINI_EMBEDDING_MODEL: "gemini-embedding-2",
  });
  assert.equal(parsed.PORT, 4000);
  assert.equal(typeof parsed.PORT, "number");
});

test("HealthResponseSchema validates server health structure", () => {
  const healthData = HealthResponseSchema.parse({
    status: "ok",
    service: "Evidence-Based AI CV Builder API",
    version: "0.1.0-scaffold",
    models: {
      generation: "gemini-3.5-flash-lite",
      embedding: "gemini-embedding-2",
    },
    apiKeyConfigured: false,
  });

  assert.equal(healthData.status, "ok");
  assert.equal(healthData.models.embedding, "gemini-embedding-2");
});

test("getServerConfig returns active environment configuration with correct models", () => {
  const config = getServerConfig();
  assert.ok(config);
  assert.equal(config.GEMINI_GENERATION_MODEL, "gemini-3.5-flash-lite");
  assert.equal(config.GEMINI_EMBEDDING_MODEL, "gemini-embedding-2");
});
