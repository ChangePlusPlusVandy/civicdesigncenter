import { existsSync } from "node:fs";
import path from "node:path";
import express, { type RequestHandler, type Router } from "express";
import { ENGINE_VERSION } from "@cs/engine";
import type { HealthResponse } from "@cs/shared";
import { cors, parseCorsOrigins, type OriginCheck } from "./cors.ts";
import { jsonErrors } from "./http-error.ts";
import { securityHeaders } from "./security-headers.ts";
import type { Sandbox } from "./sandbox/index.ts";

type AppOptions = {
  // Built web client to serve (production). Omit in dev, where Vite serves it.
  webDist?: string;
  // The idle-builder prototype's games (docs/agents/IDLE-PROTOTYPE.md).
  sandbox?: Sandbox;
  // The main game's API and teacher sign-in (ARCHITECTURE §8).
  main?: { auth: RequestHandler; api: Router };
  // Browser origins allowed by CORS (ARCH-062). Defaults to CORS_ORIGINS.
  isAllowedOrigin?: OriginCheck;
  // Send Strict-Transport-Security over HTTPS (ARCH-065). Defaults to
  // NODE_ENV=production.
  hsts?: boolean;
};

export function createApp({
  webDist,
  sandbox,
  main,
  isAllowedOrigin = parseCorsOrigins(process.env.CORS_ORIGINS),
  hsts = process.env.NODE_ENV === "production",
}: AppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");
  // The deployed server is reached through a proxy on its own host
  // (deploy/droplet), so X-Forwarded-For counts only from a private address
  // (ARCH-066).
  app.set("trust proxy", "loopback, linklocal, uniquelocal");
  app.use(securityHeaders({ hsts }));
  app.use(cors(isAllowedOrigin));
  if (main) {
    // Before express.json(): both read their own request bodies.
    app.all("/api/auth/*path", main.auth, jsonErrors);
    app.use("/api", main.api);
  }
  app.use(express.json());

  app.get(["/healthz", "/api/healthz"], (_req, res) => {
    const body: HealthResponse = { ok: true, engineVersion: ENGINE_VERSION };
    res.json(body);
  });

  if (sandbox) {
    app.use("/api/sandbox", sandbox.router());
  }

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not_found" });
  });
  // ARCH-064: a body that is not JSON gets a JSON error, not Express's page.
  app.use("/api", jsonErrors);

  if (webDist && existsSync(webDist)) {
    const indexHtml = path.join(webDist, "index.html");
    // Vite puts a content hash in every file name under assets/, so a browser
    // can keep them for a year without asking again (ARCH-061). index.html
    // keeps the default revalidation so a deploy is picked up at once.
    app.use(
      "/assets",
      express.static(path.join(webDist, "assets"), {
        immutable: true,
        maxAge: "1y",
      }),
    );
    app.use(express.static(webDist));
    // SPA fallback: client-side routes get index.html; /api and /socket.io are left alone.
    app.get(/^(?!\/(?:api|socket\.io)(?:\/|$)).*/, (_req, res) => {
      // With `root`, send checks only "index.html" for dotfiles, so a checkout
      // under a dot-directory (such as ~/.cache/) is still served.
      res.sendFile(path.basename(indexHtml), { root: webDist });
    });
  }

  return app;
}
