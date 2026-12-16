import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { apiRouter } from "./src/server/index.ts";
import { getServerConfig } from "./src/server/config.ts";
import { startSessionSweeper } from "./src/server/sessionGuard.ts";
import { parseTrustProxy } from "./src/server/trustProxy.ts";
import { BASE_PATH } from "./src/server/basePath.ts";
import { uploadGate } from "./src/server/uploadGate.ts";

dotenv.config();

async function startServer() {
  const app = express();
  const config = getServerConfig();
  const PORT = config.PORT;
  // Bind to loopback behind a reverse proxy in production so clients cannot bypass HTTPS
  // or the proxy's client-IP header. Development keeps the previous 0.0.0.0 default.
  const HOST = process.env.HOST || (process.env.NODE_ENV === "production" ? "127.0.0.1" : "0.0.0.0");

  // Only trust X-Forwarded-For from the configured proxy (e.g. "loopback" for Caddy on the
  // same host). Untrusted clients cannot spoof their IP to bypass per-IP rate limits.
  app.set("trust proxy", parseTrustProxy(process.env.TRUST_PROXY));
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    next();
  });

  // Upload limit: one file of up to 7 MB, base64-encoded inside JSON.
  // At most MAX_CONCURRENT_UPLOADS (4) bodies over 1 MB are read at once; extras get 429 before reading.
  app.use(uploadGate);
  app.use(express.json({ limit: "12mb" }));
  startSessionSweeper();

  // Mount API routes first
  app.use(`${BASE_PATH}/api`, apiRouter);
  // Body-parser failures (oversized or malformed JSON) get a clear JSON message, never a stack trace.
  app.use(`${BASE_PATH}/api`, (err: { type?: string; status?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!err) return next();
    if (err.type === "entity.too.large") {
      res.status(413).json({ error: "That file is too large. Please upload a file under 7 MB." });
      return;
    }
    res.status(err.status && err.status < 500 ? err.status : 500).json({ error: "The request could not be processed." });
  });

  // Vite middleware for development vs static build for production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    const sendApp = (_req: express.Request, res: express.Response) => res.sendFile(path.join(distPath, "index.html"));
    if (BASE_PATH) {
      // Served below a path on a shared host: only BASE_PATH/... belongs to this app.
      // Exactly BASE_PATH (no trailing slash) -> BASE_PATH/. Express routing is not strict, so compare the raw path.
      app.use((req, res, next) => {
        const [pathname, query] = req.originalUrl.split("?");
        if (pathname === BASE_PATH) return res.redirect(301, `${BASE_PATH}/${query ? `?${query}` : ""}`);
        next();
      });
      app.use(BASE_PATH, express.static(distPath, { index: false, maxAge: "1h", redirect: false }));
      app.get(`${BASE_PATH}/*`, sendApp);
      app.use((_req, res) => res.status(404).type("text/plain").send("Not found"));
    } else {
      app.use(express.static(distPath, { index: false, maxAge: "1h" }));
      app.get("*", sendApp);
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`[Server] Evidence-Based AI CV Builder running on http://${HOST}:${PORT}${BASE_PATH}/ (build ${process.env.BUILD_ID || "local"})`);
  });
}

startServer().catch((error) => {
  console.error("[Server] Fatal error starting server:", error);
  process.exit(1);
});

