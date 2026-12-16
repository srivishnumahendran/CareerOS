import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import type { AddressInfo } from "node:net";

// Isolated, deterministic environment: no key, persisted AI counter in a temp dir.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "careeros-guard-"));
process.env.AI_USAGE_FILE = path.join(tmp, "ai-usage.json");
process.env.GEMINI_API_KEY = ""; // empty, so dotenv cannot load a real key from a local .env

const { apiRouter } = await import("../src/server/index.ts");
const { sweepInactive, sessionLimits, resetSessionGuard } = await import("../src/server/sessionGuard.ts");
const { guardAiCall, AiGuardError, publicErrorMessage, resetAiGuardForTests, aiUsageStats } = await import("../src/server/aiGuard.ts");
const { requestContext } = await import("../src/server/requestContext.ts");

let base = "";
let server: import("node:http").Server;

before(async () => {
  const app = express();
  app.set("trust proxy", "loopback");
  app.use(express.json({ limit: "12mb" }));
  app.use("/api", apiRouter);
  app.get("/whoami", (req, res) => res.json({ ip: req.ip }));
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

/** A minimal cookie-keeping client, i.e. one browser. */
function browser() {
  let cookie = "";
  return async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, body: await res.json().catch(() => null), setCookie: set };
  };
}

test("Demo protection: the session cookie is HttpOnly and scoped to the API", async () => {
  const a = browser();
  const r = await a("POST", "/api/profile/start");
  assert.equal(r.status, 200);
  assert.match(r.setCookie || "", /careeros_sid=[A-Za-z0-9_-]{43}/);
  assert.match(r.setCookie || "", /HttpOnly/i);
  assert.match(r.setCookie || "", /Path=\/api/i);
  assert.match(r.setCookie || "", /SameSite=Lax/i);
});

test("Demo protection: another browser cannot read or change a candidate by using its ID", async () => {
  const owner = browser();
  const intruder = browser();
  const { body } = await owner("POST", "/api/profile/start");
  const id = body.user_id as string;
  await intruder("POST", "/api/profile/start"); // intruder has its own valid session

  assert.equal((await owner("GET", `/api/profile/${id}`)).status, 200);
  const attempts = [
    await intruder("GET", `/api/profile/${id}`),
    await intruder("GET", `/api/profile/${id}/confirmed`),
    await intruder("GET", `/api/agent/${id}/state`),
    await intruder("POST", `/api/profile/${id}/correction`, { action: "add_fact", section: "skills", data: { name: "Hacking" } }),
    await intruder("POST", "/api/profile/extract-introduction", { user_id: id, introduction: "My skills are Python." }),
    await intruder("GET", `/api/career/evidence/${id}`),
    await intruder("POST", "/api/career/evidence/approve", { userId: id, recordId: "x", selectedSkills: [], achievement: "x" }),
    await intruder("POST", "/api/cv/generate", { userId: id, documentId: "graduate_ai_engineer" }),
    await intruder("POST", "/api/cv/pdf", { cv: { user_id: id } }),
    await intruder("POST", `/api/jobs/retrieve/${id}`),
  ];
  for (const r of attempts) {
    assert.equal(r.status, 410);
    assert.equal(r.body.code, "SESSION_EXPIRED");
  }
  // The intruder's correction attempt did not change the owner's draft.
  const draft = (await owner("GET", `/api/profile/${id}`)).body.draft;
  assert.equal(draft.skills.items.length, 0);
});

test("Demo protection: unknown, expired and foreign IDs get the same message (no existence oracle)", async () => {
  const a = browser();
  await a("POST", "/api/profile/start");
  const unknown = await a("GET", "/api/profile/user_00000000-0000-4000-8000-000000000000");
  assert.equal(unknown.status, 410);
  assert.match(unknown.body.error, /temporary session has ended/);
});

test("Demo protection: inactive sessions are deleted and the owner gets a recovery message", async () => {
  const a = browser();
  const { body } = await a("POST", "/api/profile/start");
  assert.equal((await a("GET", `/api/profile/${body.user_id}`)).status, 200);
  const removed = sweepInactive(Date.now() + sessionLimits.ttlMs + 1000);
  assert.ok(removed >= 1);
  const after = await a("GET", `/api/profile/${body.user_id}`);
  assert.equal(after.status, 410);
  assert.match(after.body.error, /start a new profile/i);
  resetSessionGuard();
});

test("AI guard: the operator kill switch stops calls before they reach the provider", async () => {
  resetAiGuardForTests();
  process.env.AI_ENABLED = "false";
  let called = 0;
  await assert.rejects(guardAiCall(async () => { called++; return "x"; }), (e: unknown) => e instanceof AiGuardError && (e as InstanceType<typeof AiGuardError>).code === "AI_DISABLED");
  assert.equal(called, 0);
  delete process.env.AI_ENABLED;
});

test("AI guard: the daily aggregate limit is enforced and survives a restart", async () => {
  resetAiGuardForTests();
  fs.rmSync(process.env.AI_USAGE_FILE!, { force: true });
  process.env.AI_DAILY_REQUEST_LIMIT = "2";
  await guardAiCall(async () => 1);
  await guardAiCall(async () => 2);
  await assert.rejects(guardAiCall(async () => 3), /today's AI usage limit/);
  resetAiGuardForTests(); // simulate a process restart: in-memory state is gone
  assert.equal(aiUsageStats().requestsToday, 2);
  await assert.rejects(guardAiCall(async () => 4), /today's AI usage limit/);
  delete process.env.AI_DAILY_REQUEST_LIMIT;
  fs.rmSync(process.env.AI_USAGE_FILE!, { force: true });
  resetAiGuardForTests();
});

test("AI guard: per-browser hourly limit applies inside a request context", async () => {
  resetAiGuardForTests();
  process.env.AI_SESSION_HOURLY_LIMIT = "1";
  await requestContext.run({ sid: "s1", ip: "203.0.113.1" }, async () => {
    await guardAiCall(async () => 1);
    await assert.rejects(guardAiCall(async () => 2), /hourly limit/);
  });
  await requestContext.run({ sid: "s2", ip: "203.0.113.2" }, () => guardAiCall(async () => 3));
  delete process.env.AI_SESSION_HOURLY_LIMIT;
  resetAiGuardForTests();
});

test("AI guard: concurrency is bounded and excess callers get a busy message", async () => {
  resetAiGuardForTests();
  process.env.AI_MAX_CONCURRENT = "1";
  process.env.AI_MAX_QUEUE = "0";
  let release!: () => void;
  const first = guardAiCall(() => new Promise<string>((r) => { release = () => r("done"); }));
  await assert.rejects(guardAiCall(async () => "second"), /busy/);
  release();
  assert.equal(await first, "done");
  delete process.env.AI_MAX_CONCURRENT;
  delete process.env.AI_MAX_QUEUE;
  resetAiGuardForTests();
});

test("AI guard: slow provider calls time out with a plain message", async () => {
  resetAiGuardForTests();
  process.env.AI_TIMEOUT_MS = "1000";
  await assert.rejects(guardAiCall(() => new Promise((r) => setTimeout(r, 1500))), /took too long/);
  delete process.env.AI_TIMEOUT_MS;
  resetAiGuardForTests();
});

test("Errors: raw provider errors, model names and keys are never shown to users", () => {
  const provider = Object.assign(new Error('{"error":{"code":404,"message":"models/gemini-x is not found for API version v1beta","status":"NOT_FOUND"}}'), { status: 404 });
  assert.equal(publicErrorMessage(provider), "The AI service could not complete this request. Please try again later.");
  const key = new Error("API key not valid. Please pass a valid API key. AQ.secret-value");
  assert.doesNotMatch(publicErrorMessage(key), /AQ\.|secret/);
  const missing = new Error("GEMINI_API_KEY environment variable is missing or unconfigured.");
  assert.equal(publicErrorMessage(missing), "AI features are not configured on this server.");
  // App-authored validation messages still reach the user.
  assert.equal(publicErrorMessage(new Error("Invalid PNG file.")), "Invalid PNG file.");
});

test("Career tools without a key return a plain message, not a provider dump", async () => {
  const a = browser();
  const { body } = await a("POST", "/api/profile/start");
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(32)]).toString("base64");
  const r = await a("POST", "/api/career/evidence/analyze", { userId: body.user_id, file: { filename: "a.png", mimeType: "image/png", data: png } });
  assert.equal(r.status, 502);
  assert.equal(r.body.error, "AI features are not configured on this server.");
  const bad = await a("POST", "/api/career/evidence/analyze", { userId: body.user_id, file: { filename: "a.png" } });
  assert.equal(bad.status, 400);
  assert.doesNotMatch(bad.body.error, /invalid_type|"path"|received undefined/);
});

test("Proxy handling: a client cannot spoof its IP through X-Forwarded-For", async () => {
  // Behind Caddy, the proxy appends the real client address; earlier entries are client-controlled.
  const res = await fetch(`${base}/whoami`, { headers: { "X-Forwarded-For": "9.9.9.9, 198.51.100.7" } });
  assert.equal((await res.json()).ip, "198.51.100.7");
});

test("TRUST_PROXY parsing: 'false' and unset trust nobody, names pass through, 'true' is refused", async () => {
  const { parseTrustProxy } = await import("../src/server/trustProxy.ts");
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy("false"), false);
  assert.equal(parseTrustProxy(" "), false);
  assert.equal(parseTrustProxy("1"), 1);
  assert.equal(parseTrustProxy("loopback, uniquelocal"), "loopback, uniquelocal");
  assert.throws(() => parseTrustProxy("true"), /X-Forwarded-For/);
});

test("Shared-host base path: validated prefix, API URLs prefixed in the browser, others untouched", async () => {
  const { normaliseBasePath } = await import("../src/server/basePath.ts");
  const { withBasePath } = await import("../src/lib/apiPath.ts");
  assert.equal(normaliseBasePath(undefined), "");
  assert.equal(normaliseBasePath("/careeros/"), "/careeros");
  assert.throws(() => normaliseBasePath("careeros"));
  assert.throws(() => normaliseBasePath("/a/b"));
  assert.equal(withBasePath("/api/profile/start", "/careeros/"), "/careeros/api/profile/start");
  assert.equal(withBasePath("/api/profile/start", "/"), "/api/profile/start");
  assert.equal(withBasePath("https://example.com/api/x", "/careeros/"), "https://example.com/api/x");
  assert.equal(withBasePath("/assets/a.js", "/careeros/"), "/assets/a.js");
});

test("Upload gate: only a bounded number of large bodies are read at once; small requests pass", async () => {
  const { uploadGate, uploadsInFlight } = await import("../src/server/uploadGate.ts");
  const { EventEmitter } = await import("node:events");
  const mkRes = () => { const r: any = new EventEmitter(); r.headers = {}; r.statusCode = 200; r.body = undefined;
    r.setHeader = (k: string, v: string) => { r.headers[k] = v; }; r.status = (c: number) => { r.statusCode = c; return r; }; r.json = (b: unknown) => { r.body = b; return r; }; return r; };
  const big = { headers: { "content-length": String(7 * 1024 * 1024) } } as any;
  const held: any[] = []; let passed = 0;
  for (let i = 0; i < 6; i++) { const res = mkRes(); uploadGate(big, res, () => { passed += 1; }); held.push(res); }
  assert.equal(passed, 4);
  assert.equal(held.filter((r) => r.statusCode === 429).length, 2);
  assert.equal(held[5].headers["Retry-After"], "10");
  let small = 0; uploadGate({ headers: { "content-length": "500" } } as any, mkRes(), () => { small += 1; });
  assert.equal(small, 1, "small JSON requests are never gated");
  held.slice(0, 4).forEach((r) => r.emit("finish"));
  held.slice(0, 4).forEach((r) => r.emit("close"));
  assert.equal(uploadsInFlight(), 0, "slots are released exactly once");
});

// ---- New-profile allowance: reuse instead of re-creating, and a clear, timed refusal -------

test("Profile allowance: reloads and repeat clicks reuse this browser's blank profile", async () => {
  resetSessionGuard();
  const saved = sessionLimits.newSessionsPerIpPerHour;
  sessionLimits.newSessionsPerIpPerHour = 2;
  try {
    const a = browser();
    const first = await a("POST", "/api/profile/start");
    // Page reloads, React effect re-runs and double-clicks: same profile, no new admissions.
    const again = await Promise.all([a("POST", "/api/profile/start"), a("POST", "/api/profile/start")]);
    for (const r of again) assert.equal(r.body.user_id, first.body.user_id);
    // Reads (background refreshes) do not count as use.
    await a("GET", `/api/profile/${first.body.user_id}`);
    assert.equal((await a("POST", "/api/profile/start")).body.user_id, first.body.user_id);
    // Only one admission was used, so another browser on the same network still gets one.
    assert.equal((await browser()("POST", "/api/profile/start")).status, 200);
  } finally {
    sessionLimits.newSessionsPerIpPerHour = saved;
    resetSessionGuard();
  }
});

test("Profile allowance: a profile that has been written to is not reused", async () => {
  resetSessionGuard();
  const a = browser();
  const first = (await a("POST", "/api/profile/start")).body.user_id;
  const w = await a("POST", `/api/profile/${first}/correction`, { action: "add_fact", section: "skills", data: { name: "Python" } });
  assert.equal(w.status, 200);
  const second = (await a("POST", "/api/profile/start")).body.user_id;
  assert.notEqual(second, first);
  resetSessionGuard();
});

test("Profile allowance: the limit is a distinct, timed refusal and still protects against new profiles", async () => {
  resetSessionGuard();
  const saved = sessionLimits.newSessionsPerIpPerHour;
  sessionLimits.newSessionsPerIpPerHour = 3;
  try {
    for (let i = 0; i < 3; i++) assert.equal((await browser()("POST", "/api/profile/start")).status, 200);
    const fresh = browser();
    const refused = await fetch(base + "/api/profile/start", { method: "POST" });
    const body = await refused.json();
    assert.equal(refused.status, 429);
    assert.equal(body.code, "PROFILE_LIMIT");
    assert.ok(body.retryAfterSeconds > 3500 && body.retryAfterSeconds <= 3600, String(body.retryAfterSeconds));
    assert.equal(refused.headers.get("retry-after"), String(body.retryAfterSeconds));
    assert.match(body.error, /3 new profiles in the last hour/);
    assert.match(body.error, /about 60 minutes/);
    // Extraction that would need a new profile is refused the same way, before any AI call.
    const ex = await fresh("POST", "/api/profile/extract-introduction", { introduction: "My skills are Python." });
    assert.equal(ex.status, 429);
    assert.equal(ex.body.code, "PROFILE_LIMIT");
  } finally {
    sessionLimits.newSessionsPerIpPerHour = saved;
    resetSessionGuard();
  }
});

test("Profile allowance: a browser holding a blank profile can still extract while the network is limited", async () => {
  resetSessionGuard();
  const saved = sessionLimits.newSessionsPerIpPerHour;
  sessionLimits.newSessionsPerIpPerHour = 1;
  try {
    const a = browser();
    const id = (await a("POST", "/api/profile/start")).body.user_id;
    assert.equal((await browser()("POST", "/api/profile/start")).body.code, "PROFILE_LIMIT");
    // No user_id sent (as after a reload before the client learnt its ID): the blank profile is reused.
    const ex = await a("POST", "/api/profile/extract-introduction", { introduction: "My skills are Python." });
    assert.notEqual(ex.status, 429);
    assert.equal((await a("GET", `/api/profile/${id}`)).body.turns.length, 1);
  } finally {
    sessionLimits.newSessionsPerIpPerHour = saved;
    resetSessionGuard();
  }
});

test("Profile allowance: retry time is when the oldest admission in the window turns an hour old", async () => {
  resetSessionGuard();
  const { admitNewSession } = await import("../src/server/sessionGuard.ts");
  const saved = sessionLimits.newSessionsPerIpPerHour;
  sessionLimits.newSessionsPerIpPerHour = 2;
  try {
    const req = { ip: "203.0.113.9" } as import("express").Request;
    const t0 = 1_000_000_000_000;
    assert.ok(admitNewSession(req, t0).ok);
    assert.ok(admitNewSession(req, t0 + 10 * 60_000).ok);
    const r = admitNewSession(req, t0 + 20 * 60_000);
    assert.equal(r.code, "PROFILE_LIMIT");
    assert.equal(r.retryAfterSeconds, 40 * 60);
    assert.ok(admitNewSession(req, t0 + 60 * 60_000).ok, "slot frees exactly an hour after the oldest");
    assert.equal(admitNewSession({ ip: "198.51.100.4" } as import("express").Request, t0 + 20 * 60_000).ok, true, "other networks are unaffected");
  } finally {
    sessionLimits.newSessionsPerIpPerHour = saved;
    resetSessionGuard();
  }
});

test("Profile allowance (client): limit responses are recognised and other errors are not", async () => {
  const { profileLimitFrom, describeRetryTime } = await import("../src/lib/profileLimit.ts");
  const now = 1_000_000_000_000;
  const l = profileLimitFrom(429, { code: "PROFILE_LIMIT", error: "limit", retryAfterSeconds: 600 }, "600", now);
  assert.equal(l?.until, now + 600_000);
  assert.equal(profileLimitFrom(429, { code: "PROFILE_LIMIT" }, "120", now)?.until, now + 120_000);
  assert.equal(profileLimitFrom(429, { error: "Too many requests" }, null, now), null, "AI or API rate limits are not this");
  assert.equal(profileLimitFrom(502, { code: "PROFILE_LIMIT" }, null, now), null);
  assert.match(describeRetryTime(now + 12 * 60_000 - 5, now, "en-GB"), /in about 12 minutes\)$/);
  assert.match(describeRetryTime(now + 30_000, now, "en-GB"), /in about 1 minute\)$/);
});
