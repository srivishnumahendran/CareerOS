import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { apiRouter } from "./src/server/index.ts";
import { getServerConfig } from "./src/server/config.ts";

dotenv.config();

async function startServer() {
  const app = express();
  const config = getServerConfig();
  const PORT = config.PORT;

  app.use(express.json());

  // Mount API routes first
  app.use("/api", apiRouter);

  // Vite middleware for development vs static build for production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[Server] Evidence-Based AI CV Builder running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error("[Server] Fatal error starting server:", error);
  process.exit(1);
});
