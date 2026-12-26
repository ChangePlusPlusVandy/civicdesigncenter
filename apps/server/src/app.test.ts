import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isHealthResponse } from "@cs/shared";
import { createApp } from "./app.ts";
import { parseCorsOrigins } from "./cors.ts";
import { CONTENT_SECURITY_POLICY } from "./security-headers.ts";

let server: Server;
let baseUrl: string;
let webDist: string;

beforeAll(async () => {
  webDist = mkdtempSync(path.join(tmpdir(), "web-dist-"));
  writeFileSync(
    path.join(webDist, "index.html"),
    "<!doctype html><title>spa</title>",
  );
  mkdirSync(path.join(webDist, "assets"));
  writeFileSync(path.join(webDist, "assets", "index-abc123.js"), "export {};");
  server = createApp({
    webDist,
    isAllowedOrigin: parseCorsOrigins(
      "https://extra.example.org/, https://civicdesigncenter-*-changeplusplus.vercel.app",
    ),
  }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  rmSync(webDist, { recursive: true, force: true });
});

describe("server app", () => {
  it("responds to health checks", async () => {
    for (const route of ["/healthz", "/api/healthz"]) {
      const res = await fetch(baseUrl + route);
      expect(res.status).toBe(200);
      expect(isHealthResponse(await res.json())).toBe(true);
    }
  });

  it("returns JSON 404 for unknown API routes", async () => {
    const res = await fetch(`${baseUrl}/api/nope`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("answers a body that is not JSON with a JSON error (ARCH-064)", async () => {
    const res = await fetch(`${baseUrl}/api/sandbox/games`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{oops",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "BAD_REQUEST",
      message: "The request is not JSON.",
    });
  });

  it("serves the SPA for client-side routes", async () => {
    const res = await fetch(`${baseUrl}/play/ABC123`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<title>spa</title>");
  });

  it("lets browsers keep hashed assets but revalidate index.html (ARCH-061)", async () => {
    const asset = await fetch(`${baseUrl}/assets/index-abc123.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );

    for (const route of ["/", "/city/ABC123"]) {
      const page = await fetch(baseUrl + route);
      expect(page.headers.get("cache-control")).not.toContain("immutable");
    }
  });

  it("does not serve the SPA for socket.io paths", async () => {
    const res = await fetch(`${baseUrl}/socket.io/`);
    expect(res.status).toBe(404);
  });
});

describe("a web build under a dot-directory", () => {
  // A checkout under ~/.cache used to answer every
  // client-side route with "Not Found": send refused the absolute path.
  it("still serves the SPA for client-side routes", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "web-dist-"));
    const dist = path.join(root, ".hidden", "dist");
    mkdirSync(dist, { recursive: true });
    writeFileSync(path.join(dist, "index.html"), "<title>dotted</title>");
    const dotted = createApp({ webDist: dist }).listen(0);
    await new Promise<void>((resolve) => dotted.once("listening", resolve));
    const port = (dotted.address() as AddressInfo).port;
    try {
      for (const route of ["/", "/play/ABC123"]) {
        const res = await fetch(`http://localhost:${port}${route}`);
        expect(res.status).toBe(200);
        expect(await res.text()).toContain("<title>dotted</title>");
      }
      // Dotfiles inside the build are still refused.
      writeFileSync(path.join(dist, ".env"), "SECRET=1");
      const env = await fetch(`http://localhost:${port}/.env`);
      expect(await env.text()).not.toContain("SECRET");
    } finally {
      dotted.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("CORS (ARCH-062)", () => {
  const allowedOrigins = [
    "https://civicdesigncenter-abc123-changeplusplus.vercel.app",
    "https://extra.example.org",
  ];

  for (const origin of allowedOrigins) {
    it(`allows ${origin}`, async () => {
      const res = await fetch(`${baseUrl}/api/healthz`, {
        headers: { Origin: origin },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
      expect(res.headers.get("vary")).toContain("Origin");
    });

    it(`answers preflight from ${origin}`, async () => {
      const res = await fetch(`${baseUrl}/api/healthz`, {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": "POST",
        },
      });
      expect(res.status).toBe(204);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
      expect(res.headers.get("access-control-allow-methods")).toContain("POST");
      expect(res.headers.get("access-control-allow-headers")).toContain(
        "Authorization",
      );
    });
  }

  it("allows the server's own origin", async () => {
    const res = await fetch(`${baseUrl}/api/healthz`, {
      headers: { Origin: baseUrl },
    });
    expect(res.headers.get("access-control-allow-origin")).toBe(baseUrl);
  });

  it("sends no CORS headers to unlisted origins", async () => {
    for (const origin of [
      "https://evil.example.com",
      "http://civicdesigncenter-abc-changeplusplus.vercel.app",
      "https://evil.vercel.app",
      "https://civicdesigncenter-x-attacker.vercel.app",
      "https://civicdesigncenter-x-changeplusplus.vercel.app.evil.com",
      "https://civicdesigncenter-x.evil-changeplusplus.vercel.app",
      "not a url",
    ]) {
      const res = await fetch(`${baseUrl}/api/healthz`, {
        headers: { Origin: origin },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    }
  });
});

describe("parseCorsOrigins", () => {
  it("refuses patterns that trust a whole hosting domain", () => {
    for (const value of ["*", "https://*.vercel.app", "https://a-*.vercel.app"])
      expect(() => parseCorsOrigins(value)).toThrow("CORS_ORIGINS");
  });

  it("allows nothing when unset", () => {
    expect(parseCorsOrigins(undefined)("https://a.vercel.app")).toBe(false);
  });
});

describe("security headers (ARCH-065)", () => {
  it("sends them on the SPA, static files and the API", async () => {
    for (const route of ["/play/ABC123", "/index.html", "/api/healthz"]) {
      const res = await fetch(baseUrl + route);
      const csp = res.headers.get("content-security-policy") ?? "";
      expect(csp, route).toBe(CONTENT_SECURITY_POLICY);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
      expect(res.headers.get("referrer-policy")).toBe("same-origin");
    }
  });

  it("allows only this origin's scripts and frames", () => {
    const policy = new Map(
      CONTENT_SECURITY_POLICY.split("; ").map((d) => {
        const [name, ...sources] = d.split(" ");
        return [name, sources.join(" ")];
      }),
    );
    expect(policy.get("script-src")).toBe("'self'");
    expect(policy.get("frame-ancestors")).toBe("'self'");
    expect(policy.get("object-src")).toBe("'none'");
    expect(policy.get("base-uri")).toBe("'none'");
  });

  it("sends Strict-Transport-Security only over HTTPS when asked to", async () => {
    const hsts = async (hsts: boolean, headers: Record<string, string>) => {
      const app = createApp({ hsts }).listen(0);
      await new Promise<void>((resolve) => app.once("listening", resolve));
      const { port } = app.address() as AddressInfo;
      try {
        const res = await fetch(`http://localhost:${port}/healthz`, {
          headers,
        });
        return res.headers.get("strict-transport-security");
      } finally {
        app.close();
      }
    };
    // Through our own proxy (loopback here), which reports the scheme.
    const https = { "x-forwarded-proto": "https" };
    expect(await hsts(true, https)).toBe("max-age=15552000");
    expect(await hsts(true, {})).toBeNull();
    expect(await hsts(false, https)).toBeNull();
  });
});

describe("client address (ARCH-066)", () => {
  it("trusts X-Forwarded-For only from loopback and private addresses", () => {
    const trusts = createApp().get("trust proxy fn") as (
      address: string,
      hop: number,
    ) => boolean;
    for (const proxy of ["127.0.0.1", "::1", "172.18.0.2", "10.0.0.5"]) {
      expect(trusts(proxy, 0), proxy).toBe(true);
    }
    for (const client of ["203.0.113.9", "2001:db8::1"]) {
      expect(trusts(client, 0), client).toBe(false);
    }
  });

  it("takes the address the proxy appended, not one the client sent", async () => {
    const app = createApp();
    app.get("/whoami", (req, res) => {
      res.json({ ip: req.ip });
    });
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://localhost:${port}/whoami`, {
        headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.9" },
      });
      expect(await res.json()).toEqual({ ip: "203.0.113.9" });
    } finally {
      server.close();
    }
  });
});

describe("production start", () => {
  it("boots with no options and no env vars and serves /healthz", async () => {
    const bare = createApp().listen(0);
    await new Promise<void>((resolve) => bare.once("listening", resolve));
    const port = (bare.address() as AddressInfo).port;
    try {
      const res = await fetch(`http://localhost:${port}/healthz`);
      expect(res.status).toBe(200);
      expect(isHealthResponse(await res.json())).toBe(true);
    } finally {
      bare.close();
    }
  });
});
