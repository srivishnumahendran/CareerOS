/**
 * Client-side handling of the demo's new-profile allowance (HTTP 429, code PROFILE_LIMIT).
 * This is a safeguard against automated abuse, not an extraction failure, so the UI shows it
 * separately, keeps the user's text, and disables retries until the stated time.
 */

export interface ProfileLimit {
  /** Epoch milliseconds when another profile may be started. */
  until: number;
  message: string;
}

/** Returns the limit details if this response is a new-profile limit refusal, otherwise null. */
export function profileLimitFrom(
  status: number,
  body: { code?: unknown; error?: unknown; retryAfterSeconds?: unknown } | null | undefined,
  retryAfterHeader: string | null,
  now = Date.now()
): ProfileLimit | null {
  if (status !== 429 || body?.code !== "PROFILE_LIMIT") return null;
  const fromBody = Number(body.retryAfterSeconds);
  const fromHeader = Number(retryAfterHeader);
  const seconds = Number.isFinite(fromBody) && fromBody > 0 ? fromBody
    : Number.isFinite(fromHeader) && fromHeader > 0 ? fromHeader
    : 15 * 60; // conservative fallback if neither is present
  return {
    until: now + Math.ceil(seconds) * 1000,
    message: typeof body.error === "string" ? body.error : "The demo's new-profile limit for this network has been reached.",
  };
}

/** "10:08 (in about 12 minutes)" in the visitor's local time. */
export function describeRetryTime(until: number, now = Date.now(), locale?: string): string {
  const minutes = Math.max(1, Math.ceil((until - now) / 60_000));
  const clock = new Date(until).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return `${clock} (in about ${minutes} minute${minutes === 1 ? "" : "s"})`;
}
