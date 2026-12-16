import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { requestContext } from "./requestContext.ts";
import { BASE_PATH } from "./basePath.ts";
import { getUserSession, deleteUserSession, countUserSessions } from "../services/profileService.ts";
import { deleteAgentState } from "../services/agentService.ts";
import { deleteEvidence } from "../services/careerToolsService.ts";

/**
 * Temporary-session access control for the public demo.
 *
 * Candidate sessions live only in this process's memory. A random, HttpOnly browser cookie
 * (the "browser session") owns the candidate IDs it created; every request that names a
 * candidate ID must come from the owning browser. Knowing or guessing another candidate's
 * ID is therefore not enough to read or change it.
 *
 * Inactive candidates are deleted after SESSION_TTL_MINUTES. Everything is lost on restart.
 */

const COOKIE = "careeros_sid";
const num = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

export const sessionLimits = {
  ttlMs: num("SESSION_TTL_MINUTES", 120) * 60_000,
  maxSessions: num("MAX_ACTIVE_SESSIONS", 300),
  newSessionsPerIpPerHour: num("NEW_SESSIONS_PER_IP_PER_HOUR", 30),
  sweepMs: 5 * 60_000,
};

export const SESSION_EXPIRED_MESSAGE =
  "This temporary session has ended: it expired after inactivity, the demo server restarted, or it belongs to another browser. Nothing was saved. Please start a new profile.";

interface BrowserSession { userIds: Set<string>; lastSeen: number }
const browsers = new Map<string, BrowserSession>();
const candidateLastSeen = new Map<string, number>();
const newSessionLog = new Map<string, number[]>();


function parseCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

function isValidSid(sid: string | undefined): sid is string {
  return typeof sid === "string" && /^[A-Za-z0-9_-]{43}$/.test(sid);
}

/** Ensures every API request has a browser session cookie and runs inside the request context. */
export function browserSessionMiddleware(req: Request, res: Response, next: NextFunction) {
  let sid = parseCookie(req.headers.cookie, COOKIE);
  if (!isValidSid(sid)) {
    sid = crypto.randomBytes(32).toString("base64url");
    res.cookie(COOKIE, sid, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: `${BASE_PATH}/api`,
    });
  }
  (req as Request & { sid: string }).sid = sid;
  const browser = browsers.get(sid);
  if (browser) browser.lastSeen = Date.now();
  requestContext.run({ sid, ip: req.ip || "unknown" }, next);
}

export function sidOf(req: Request): string {
  return (req as Request & { sid: string }).sid;
}

function touch(userId: string) {
  candidateLastSeen.set(userId, Date.now());
}

/** Records that the requesting browser owns a newly created candidate session. */
export function claimCandidate(req: Request, userId: string) {
  const sid = sidOf(req);
  const browser = browsers.get(sid) || { userIds: new Set<string>(), lastSeen: Date.now() };
  browser.userIds.add(userId);
  browser.lastSeen = Date.now();
  browsers.set(sid, browser);
  touch(userId);
}

export function ownsCandidate(req: Request, userId: string): boolean {
  return Boolean(browsers.get(sidOf(req))?.userIds.has(userId)) && Boolean(getUserSession(userId));
}

/** Responds with the same "ended" message whether the ID is unknown, expired or someone else's. */
export function rejectNotOwned(res: Response) {
  res.status(410).json({ error: SESSION_EXPIRED_MESSAGE, code: "SESSION_EXPIRED" });
}

/** Middleware: every candidate ID in the path or body must belong to this browser. */
export function requireCandidateOwnership(req: Request, res: Response, next: NextFunction) {
  const ids = new Set<string>();
  const add = (v: unknown) => { if (typeof v === "string" && v) ids.add(v); };
  add(req.params?.userId);
  add(req.body?.userId);
  add(req.body?.user_id);
  add(req.body?.cv?.user_id);
  for (const id of ids) {
    if (!ownsCandidate(req, id)) return rejectNotOwned(res);
    touch(id);
  }
  next();
}

/** Bounds memory: per-IP creation rate and a global cap on live sessions. */
export function admitNewSession(req: Request): { ok: boolean; status: number; error: string } {
  const now = Date.now();
  const ip = req.ip || "unknown";
  const recent = (newSessionLog.get(ip) || []).filter((t) => now - t < 3_600_000);
  if (recent.length >= sessionLimits.newSessionsPerIpPerHour) {
    return { ok: false, status: 429, error: "Too many new profiles from this network in the last hour. Please try again later." };
  }
  if (countUserSessions() >= sessionLimits.maxSessions) {
    sweepInactive();
    if (countUserSessions() >= sessionLimits.maxSessions) {
      return { ok: false, status: 503, error: "The demo is at capacity right now. Please try again in a little while." };
    }
  }
  recent.push(now);
  newSessionLog.set(ip, recent);
  return { ok: true, status: 200, error: "" };
}

export function deleteCandidate(userId: string) {
  deleteUserSession(userId);
  deleteAgentState(userId);
  deleteEvidence(userId);
  candidateLastSeen.delete(userId);
}

/** Deletes candidates inactive for longer than the TTL, and forgets empty browser sessions. */
export function sweepInactive(now = Date.now()): number {
  let removed = 0;
  for (const [userId, seen] of candidateLastSeen) {
    if (now - seen > sessionLimits.ttlMs) {
      deleteCandidate(userId);
      removed++;
    }
  }
  for (const [sid, browser] of browsers) {
    for (const id of browser.userIds) if (!candidateLastSeen.has(id)) browser.userIds.delete(id);
    if (!browser.userIds.size && now - browser.lastSeen > sessionLimits.ttlMs) browsers.delete(sid);
  }
  for (const [ip, times] of newSessionLog) {
    const kept = times.filter((t) => now - t < 3_600_000);
    if (kept.length) newSessionLog.set(ip, kept); else newSessionLog.delete(ip);
  }
  return removed;
}

let sweeper: NodeJS.Timeout | null = null;
export function startSessionSweeper() {
  if (sweeper) return;
  sweeper = setInterval(() => sweepInactive(), sessionLimits.sweepMs);
  sweeper.unref();
}

export function sessionStats() {
  return { activeCandidates: countUserSessions(), browsers: browsers.size, ttlMinutes: sessionLimits.ttlMs / 60_000, maxSessions: sessionLimits.maxSessions };
}

/** Test helper. */
export function resetSessionGuard() {
  browsers.clear();
  candidateLastSeen.clear();
  newSessionLog.clear();
}
