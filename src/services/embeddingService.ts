import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { getGeminiClient } from "./gemini.ts";
import { getServerConfig } from "../server/config.ts";
import { JobRecord } from "../types/schemas.ts";

export interface JobEmbeddingCache {
  model_name: string;
  text_hash: string;
  generated_at: string;
  embeddings: Record<string, number[]>;
}

const CACHE_FILE_PATH = path.resolve(process.cwd(), "data/.jobs_embeddings_cache.json");
export function getEmbeddingBackend(): "gemini_embedding" | "offline_test_fallback" {
  const config = getServerConfig();
  return config.GEMINI_API_KEY && config.GEMINI_API_KEY !== "YOUR_GEMINI_API_KEY"
    ? "gemini_embedding"
    : "offline_test_fallback";
}


/**
 * Explicit mathematical cosine similarity between two numeric vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) {
    return 0;
  }
  let dotProduct = 0;
  let normASq = 0;
  let normBSq = 0;
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normASq += a[i] * a[i];
    normBSq += b[i] * b[i];
  }
  if (normASq === 0 || normBSq === 0) {
    return 0;
  }
  return dotProduct / (Math.sqrt(normASq) * Math.sqrt(normBSq));
}

/**
 * Computes deterministic SHA-256 hash of all jobs text.
 */
export function computeJobsTextHash(jobs: JobRecord[]): string {
  const sortedJobs = [...jobs].sort((a, b) => a.document_id.localeCompare(b.document_id));
  const combined = sortedJobs
    .map((j) => `${j.document_id}::${j.title}::${j.description}`)
    .join("\n---\n");
  return crypto.createHash("sha256").update(combined, "utf-8").digest("hex");
}

/**
 * Deterministic term-frequency vector fallback for offline/test environments.
 * Derived from standard AI/ML and software engineering vocabulary across the 9 jobs.
 */
const VOCABULARY = [
  "agent", "agentic", "rag", "retrieval", "llm", "language", "nlp", "multimodal",
  "vision", "opencv", "video", "image", "detection", "classification", "camera",
  "recommendation", "search", "ranking", "personalisation", "filtering",
  "healthcare", "clinical", "regulated", "medical", "streaming", "batch",
  "pytorch", "tensorflow", "python", "docker", "kubernetes", "cloud", "aws", "azure",
  "graduate", "entry", "intern", "junior", "engineer", "scientist", "experiment",
  "trust", "safety", "moderation", "mining", "patterns", "algorithms", "eval"
];

export function generateDeterministicVector(text: string): number[] {
  const lower = text.toLowerCase();
  const vector: number[] = new Array(VOCABULARY.length).fill(0);
  for (let i = 0; i < VOCABULARY.length; i++) {
    const term = VOCABULARY[i];
    const regex = new RegExp(`\\b${term}\\b`, "gi");
    const matches = lower.match(regex);
    vector[i] = matches ? matches.length + 1 : 0;
  }
  // Normalize vector
  let norm = 0;
  for (const val of vector) norm += val * val;
  if (norm > 0) {
    const sqrt = Math.sqrt(norm);
    for (let i = 0; i < vector.length; i++) {
      vector[i] = vector[i] / sqrt;
    }
  }
  return vector;
}

/**
 * Generates an embedding vector using Gemini API or fallback.
 */
export async function embedText(
  text: string,
  taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY" = "RETRIEVAL_DOCUMENT"
): Promise<number[]> {
  const config = getServerConfig();
  const apiKey = config.GEMINI_API_KEY;

  if (!apiKey || apiKey === "YOUR_GEMINI_API_KEY") {
    return generateDeterministicVector(text);
  }

  try {
    const ai = getGeminiClient();
    const response = await ai.models.embedContent({
      model: config.GEMINI_EMBEDDING_MODEL,
      contents: text,
      config: {
        taskType: taskType as any,
      },
    });

    const raw = response as any;
    const values = raw.embedding?.values || raw.embeddings?.[0]?.values;
    if (Array.isArray(values) && values.length > 0) {
      return values;
    }
  } catch (err) {
    console.warn(`[EmbeddingService] Live embedding failed, falling back to deterministic vector: ${(err as Error).message}`);
  }

  return generateDeterministicVector(text);
}

/**
 * Loads or builds the job embeddings cache.
 * Validates model name, text hash, and document IDs.
 */
export async function getJobsEmbeddings(
  jobs: JobRecord[],
  options?: { forceRefresh?: boolean }
): Promise<Record<string, number[]>> {
  const config = getServerConfig();
  const currentModel = config.GEMINI_EMBEDDING_MODEL;
  const currentTextHash = computeJobsTextHash(jobs);

  // Never mix cached Gemini vectors with offline query vectors: dimensions differ.
  if (getEmbeddingBackend() === "offline_test_fallback") {
    const offline: Record<string, number[]> = {};
    for (const job of jobs) {
      offline[job.document_id] = generateDeterministicVector(`${job.title}\n${job.description}`);
    }
    return offline;
  }

  if (!options?.forceRefresh && fs.existsSync(CACHE_FILE_PATH)) {
    try {
      const cacheContent = fs.readFileSync(CACHE_FILE_PATH, "utf-8");
      const cache: JobEmbeddingCache = JSON.parse(cacheContent);

      const isModelValid = cache.model_name === currentModel;
      const isHashValid = cache.text_hash === currentTextHash;
      const allJobsPresent = jobs.every((job) => Boolean(cache.embeddings[job.document_id]));

      if (isModelValid && isHashValid && allJobsPresent) {
        return cache.embeddings;
      }
    } catch (err) {
      // Cache corrupted or invalid, recompute
    }
  }

  // Compute embeddings for all jobs
  const embeddings: Record<string, number[]> = {};
  for (const job of jobs) {
    const jobText = `${job.title}\n${job.location}\n${job.description}`;
    embeddings[job.document_id] = await embedText(jobText, "RETRIEVAL_DOCUMENT");
  }

  // Save to cache
  const cacheData: JobEmbeddingCache = {
    model_name: currentModel,
    text_hash: currentTextHash,
    generated_at: new Date().toISOString(),
    embeddings,
  };

  try {
    fs.writeFileSync(CACHE_FILE_PATH, JSON.stringify(cacheData, null, 2), "utf-8");
  } catch (err) {
    console.warn(`[EmbeddingService] Could not write cache file: ${(err as Error).message}`);
  }

  return embeddings;
}
