import type { Request, Response, NextFunction } from "express";

/**
 * Bounds memory on a shared host: at most MAX_LARGE_UPLOADS request bodies over LARGE_BODY_BYTES are read at once.
 * Extra large requests get 429; their body is discarded as it streams (never buffered), so they cost no memory. Small JSON requests are unaffected.
 * Measured: 16 concurrent 7 MB uploads raised the container's memory peak to 297 MiB without this gate.
 */
const LARGE_BODY_BYTES = 1024 * 1024;
let inFlight = 0;

export function maxLargeUploads(): number {
  const n = Number(process.env.MAX_CONCURRENT_UPLOADS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 4;
}

export function uploadGate(req: Request, res: Response, next: NextFunction) {
  const length = Number(req.headers["content-length"] || 0);
  const chunked = !req.headers["content-length"] && /chunked/i.test(String(req.headers["transfer-encoding"] || ""));
  if (length <= LARGE_BODY_BYTES && !chunked) return next();
  if (inFlight >= maxLargeUploads()) {
    // Discard the body as it streams (nothing is buffered), then answer. Answering before the body is
    // consumed would break the proxy's upload stream and surface as a 502 instead of this message.
    const reject = () => {
      if (res.headersSent) return;
      res.setHeader("Retry-After", "10");
      res.status(429).json({ error: "The demo is processing other uploads right now. Please try again in a few seconds." });
    };
    if (typeof (req as any).resume === "function") {
      req.on("end", reject);
      req.on("error", () => undefined);
      req.resume();
    } else {
      reject();
    }
    return;
  }
  inFlight += 1;
  let released = false;
  const release = () => { if (!released) { released = true; inFlight -= 1; } };
  res.on("finish", release);
  res.on("close", release);
  next();
}

export function uploadsInFlight(): number { return inFlight; }
