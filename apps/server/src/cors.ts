// CORS allow-list (ARCH-062): the server's own origin and CORS_ORIGINS.
// Nothing else is built in, so a preview host is trusted only when the
// environment names it.

import type { RequestHandler } from "express";

export type OriginCheck = (origin: string) => boolean;

// Comma-separated origins. An entry may hold one `*`, which matches letters,
// digits and hyphens inside a single host label. It must sit between fixed
// text, so "https://*.vercel.app" (every Vercel site) is refused.
//   https://demo.example.org
//   https://civicdesigncenter-*-our-team.vercel.app
export function parseCorsOrigins(value: string | undefined): OriginCheck {
  const exact = new Set<string>();
  const patterns: RegExp[] = [];
  for (const raw of (value ?? "").split(",")) {
    const entry = raw.trim().replace(/\/+$/, "");
    if (!entry) continue;
    if (!entry.includes("*")) {
      exact.add(entry);
      continue;
    }
    if (!/^https:\/\/[a-z0-9-]+-\*-[a-z0-9-]+\.[a-z0-9.-]+$/.test(entry)) {
      throw new Error(
        "CORS_ORIGINS: a pattern must look like https://name-*-team.example.com",
      );
    }
    const source = entry
      .replace(/[.]/g, "\\.")
      .replace("*", "[a-z0-9]+(?:-[a-z0-9]+)*");
    patterns.push(new RegExp(`^${source}$`));
  }
  return (origin) => exact.has(origin) || patterns.some((p) => p.test(origin));
}

// Unlisted origins get no CORS headers, so the browser blocks the response.
export function cors(isAllowed: OriginCheck): RequestHandler {
  return (req, res, next) => {
    res.vary("Origin");
    const { origin } = req.headers;
    if (!origin || !(isAllowed(origin) || isOwn(origin, req.headers.host))) {
      next();
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    if (req.method !== "OPTIONS") {
      next();
      return;
    }
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization",
    );
    res.setHeader("Access-Control-Max-Age", "86400");
    res.sendStatus(204);
  };
}

function isOwn(origin: string, host: string | undefined): boolean {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
