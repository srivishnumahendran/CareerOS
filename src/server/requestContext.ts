import { AsyncLocalStorage } from "node:async_hooks";

/** Per-request context (browser session id + client IP) used by usage limits. No imports, to avoid cycles. */
export const requestContext = new AsyncLocalStorage<{ sid: string; ip: string }>();
