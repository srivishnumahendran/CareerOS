import fs from "node:fs";
import path from "node:path";
import { requestContext } from "./requestContext.ts";

/**
 * Usage controls for paid Gemini calls. Every provider request made through getGeminiClient()
 * passes through guardAiCall(). These are request-count limits: they bound usage, but they are
 * not a monetary spending cap (token counts, and therefore cost, vary per request).
 */

const num = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
};

export function aiLimits() {
  return {
    enabled: String(process.env.AI_ENABLED ?? "true").toLowerCase() !== "false",
    dailyLimit: num("AI_DAILY_REQUEST_LIMIT", 400),
    perSessionHourly: num("AI_SESSION_HOURLY_LIMIT", 60),
    perIpHourly: num("AI_IP_HOURLY_LIMIT", 120),
    maxConcurrent: Math.max(1, num("AI_MAX_CONCURRENT", 3)),
    maxQueue: num("AI_MAX_QUEUE", 6),
    queueWaitMs: num("AI_QUEUE_WAIT_MS", 20_000),
    timeoutMs: Math.max(1_000, num("AI_TIMEOUT_MS", 45_000)),
    usageFile: process.env.AI_USAGE_FILE || path.join(process.cwd(), ".runtime", "ai-usage.json"),
  };
}

export type AiGuardCode =
  | "AI_DISABLED"
  | "AI_DAILY_LIMIT"
  | "AI_CLIENT_LIMIT"
  | "AI_BUSY"
  | "AI_TIMEOUT"
  | "AI_NOT_CONFIGURED"
  | "AI_PROVIDER_ERROR";

const PUBLIC_MESSAGES: Record<AiGuardCode, string> = {
  AI_DISABLED: "AI features are switched off on this demo right now.",
  AI_DAILY_LIMIT: "The demo has reached today's AI usage limit. AI features will be available again tomorrow (UTC).",
  AI_CLIENT_LIMIT: "You have reached the hourly limit for AI requests on this demo. Please try again later.",
  AI_BUSY: "The AI service is busy right now. Please try again in a minute.",
  AI_TIMEOUT: "The AI service took too long to respond. Please try again.",
  AI_NOT_CONFIGURED: "AI features are not configured on this server.",
  AI_PROVIDER_ERROR: "The AI service could not complete this request. Please try again later.",
};

export class AiGuardError extends Error {
  readonly code: AiGuardCode;
  readonly status: number;
  constructor(code: AiGuardCode, status = 503) {
    super(PUBLIC_MESSAGES[code]);
    this.code = code;
    this.status = status;
    this.name = "AiGuardError";
  }
}

// ---- daily aggregate counter (persisted, so a restart does not reset it) -------------------
let daily: { date: string; count: number } | null = null;
const today = () => new Date().toISOString().slice(0, 10);

function loadDaily() {
  if (daily && daily.date === today()) return daily;
  const file = aiLimits().usageFile;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    daily = parsed?.date === today() && Number.isFinite(parsed.count) ? { date: parsed.date, count: parsed.count } : { date: today(), count: 0 };
  } catch {
    daily = { date: today(), count: 0 };
  }
  return daily;
}

function saveDaily() {
  if (!daily) return;
  const file = aiLimits().usageFile;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(daily));
  } catch {
    // Not fatal: the in-memory counter still applies until restart.
  }
}

// ---- per-client hourly windows (in memory; reset on restart) -------------------------------
const windows = new Map<string, number[]>();
function hits(key: string, now: number) {
  const kept = (windows.get(key) || []).filter((t) => now - t < 3_600_000);
  windows.set(key, kept);
  return kept;
}

// ---- concurrency -------------------------------------------------------------------------
let active = 0;
const waiters: Array<() => void> = [];

async function acquire(): Promise<void> {
  const limits = aiLimits();
  if (active < limits.maxConcurrent) {
    active++;
    return;
  }
  if (waiters.length >= limits.maxQueue) throw new AiGuardError("AI_BUSY");
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      const i = waiters.indexOf(go);
      if (i >= 0) waiters.splice(i, 1);
      reject(new AiGuardError("AI_BUSY"));
    }, limits.queueWaitMs);
    const go = () => { clearTimeout(timer); active++; resolve(); };
    waiters.push(go);
  });
}

function release() {
  active = Math.max(0, active - 1);
  const next = waiters.shift();
  if (next) next();
}

/** Counts one provider request against every limit, or throws without making the request. */
function admit() {
  const limits = aiLimits();
  if (!limits.enabled) throw new AiGuardError("AI_DISABLED");
  const d = loadDaily();
  if (d.count >= limits.dailyLimit) throw new AiGuardError("AI_DAILY_LIMIT", 429);
  const now = Date.now();
  const ctx = requestContext.getStore();
  const keys = ctx ? [[`sid:${ctx.sid}`, limits.perSessionHourly], [`ip:${ctx.ip}`, limits.perIpHourly]] as const : [];
  for (const [key, limit] of keys) {
    if (hits(key, now).length >= limit) throw new AiGuardError("AI_CLIENT_LIMIT", 429);
  }
  for (const [key] of keys) hits(key, now).push(now);
  d.count++;
  saveDaily();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new AiGuardError("AI_TIMEOUT", 504)), ms); }),
  ]);
}

/**
 * Runs exactly one counted provider request. The guard itself never retries; the only retries
 * in the app are the existing withRetry() helper for profile design and evidence captions
 * (at most 3 attempts on transient errors), and each of those attempts passes through here.
 */
export async function guardAiCall<T>(call: () => Promise<T>, model = "unknown"): Promise<T> {
  const limits = aiLimits();
  await acquire();
  const started = Date.now();
  try {
    admit();
    return await withTimeout(call(), limits.timeoutMs);
  } catch (error) {
    logProviderFailure(error, model, Date.now() - started);
    throw error;
  } finally {
    release();
  }
}

/**
 * Operator diagnostics for failed provider requests. Logs only the model, HTTP status, the
 * provider's status code and duration: never prompts, candidate content, files or keys.
 */
function logProviderFailure(error: unknown, model: string, ms: number) {
  if (error instanceof AiGuardError && error.code !== "AI_TIMEOUT") return; // limits are expected
  const status = (error as { status?: number })?.status ?? (error instanceof AiGuardError ? "timeout" : "n/a");
  const providerCode = String((error as Error)?.message || "").match(/"status"\s*:\s*"([A-Z_]+)"/)?.[1] || "n/a";
  console.warn(`[ai] provider request failed model=${model.replace(/[^\w.-]/g, "")} http=${status} code=${providerCode} ms=${ms}`);
}

/**
 * A message that is safe to show users: never raw provider responses, keys, or stack traces.
 * App-authored validation messages pass through unchanged.
 */
export function publicErrorMessage(error: unknown, fallback = "The request could not be completed."): string {
  if (error instanceof AiGuardError) return error.message;
  const raw = error instanceof Error ? error.message : "";
  if (/GEMINI_API_KEY|api key|API_KEY_INVALID|PERMISSION_DENIED/i.test(raw)) return PUBLIC_MESSAGES.AI_NOT_CONFIGURED;
  if (/timed out|timeout|deadline/i.test(raw)) return PUBLIC_MESSAGES.AI_TIMEOUT;
  const status = (error as { status?: number })?.status;
  if (typeof status === "number" || /googleapis|generativelanguage|RESOURCE_EXHAUSTED|INVALID_ARGUMENT|NOT_FOUND|UNAVAILABLE|"error"\s*:|models\//i.test(raw)) {
    return PUBLIC_MESSAGES.AI_PROVIDER_ERROR;
  }
  return raw || fallback;
}

/** HTTP status for a failed request: limits are 429/503/504, provider problems 502, else 400. */
export function errorStatus(error: unknown, otherwise = 400): number {
  if (error instanceof AiGuardError) return error.status;
  const msg = publicErrorMessage(error);
  if (Object.values(PUBLIC_MESSAGES).includes(msg)) return msg === PUBLIC_MESSAGES.AI_TIMEOUT ? 504 : 502;
  return otherwise;
}

/** Operational counters for /api/health (no personal data, no secrets). */
export function aiUsageStats() {
  const limits = aiLimits();
  const d = loadDaily();
  return {
    enabled: limits.enabled,
    requestsToday: d.count,
    dailyLimit: limits.dailyLimit,
    activeCalls: active,
    queued: waiters.length,
    counterResetsOnRestart: { daily: false, hourlyPerClient: true },
  };
}

/** Test helper. */
export function resetAiGuardForTests() {
  daily = null;
  windows.clear();
  active = 0;
  waiters.length = 0;
}
