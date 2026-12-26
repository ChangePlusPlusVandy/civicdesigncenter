// Conformance: the HTTP surface and the tables (ARCHITECTURE §7, §8).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { events, games, teams } from "../db/drizzle-schema.ts";
import {
  expectDbError,
  makeEvent,
  makeGame,
  makePlayer,
  makeTeam,
  PG,
} from "../db/helpers.ts";
import { getScenario } from "../game/scenarios.ts";
import { Client, startServer, WEB, type Harness } from "./harness.ts";

let h: Harness;
beforeAll(async () => {
  h = await startServer();
});
afterAll(() => h.close());

describe("HTTP surface (ARCHITECTURE §8)", () => {
  it("ARCH-060: unknown /api/* paths answer 404 { error: not_found }", async () => {
    const game = await h.newGame();
    for (const [method, path, cookie] of [
      ["GET", "/api/nope", undefined],
      ["POST", "/api/nope/deeper", undefined],
      ["GET", "/api/games/x/y/z", h.cookie],
      ["DELETE", "/api/scenarios/extra", h.cookie],
      ["GET", `/api/games/${game.gameId}/nothing`, h.cookie],
    ] as const) {
      const res = await fetch(h.url + path, {
        method,
        headers: cookie ? { cookie } : {},
      });
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
  });

  it("ARCH-061: in production the server serves the web build and leaves /api and /socket.io to their handlers", async () => {
    const dist = mkdtempSync(join(tmpdir(), "web-dist-"));
    writeFileSync(
      join(dist, "index.html"),
      "<!doctype html><title>spa</title>",
    );
    writeFileSync(join(dist, "app.js"), "console.log(1)");
    const server = createServer(
      createApp({ webDist: dist, isAllowedOrigin: () => false }),
    );
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const base = `http://localhost:${(server.address() as AddressInfo).port}`;
    try {
      for (const path of ["/", "/play/ABCDE", "/teach/games/3"]) {
        const res = await fetch(base + path);
        expect(res.status, path).toBe(200);
        expect(await res.text()).toContain("<title>spa</title>");
      }
      expect(await (await fetch(`${base}/app.js`)).text()).toBe(
        "console.log(1)",
      );
      const api = await fetch(`${base}/api/anything`);
      expect(api.status).toBe(404);
      expect(await api.json()).toEqual({ error: "not_found" });
      expect(await (await fetch(`${base}/api/healthz`)).json()).toMatchObject({
        ok: true,
      });
      for (const path of ["/socket.io", "/socket.io/?EIO=4"]) {
        const res = await fetch(base + path);
        expect(await res.text(), path).not.toContain("<title>spa</title>");
      }
    } finally {
      server.close();
      rmSync(dist, { recursive: true, force: true });
    }
  });
});

describe("session cookie (ARCH-044)", () => {
  const EVIL = "https://evil.example.com";

  it("ARCH-044: creating a game takes the cookie only from a listed origin and only as JSON", async () => {
    const scenario = getScenario("lc2-default")!;
    const create = (headers: Record<string, string>, body?: string) =>
      fetch(`${h.url}/api/games`, {
        method: "POST",
        headers: { cookie: h.cookie, ...headers },
        body: body ?? JSON.stringify({ scenario }),
      });
    const json = { "content-type": "application/json" };

    expect((await create({ ...json, origin: WEB })).status).toBe(201);
    // The server's own origin is allowed too (ARCH-062).
    expect((await create({ ...json, origin: h.url })).status).toBe(201);
    for (const headers of [
      { ...json, origin: EVIL },
      { ...json, origin: "null" },
      { ...json, "sec-fetch-site": "cross-site" },
    ]) {
      const res = await create(headers);
      expect(res.status, JSON.stringify(headers)).toBe(403);
      expect(await res.json()).toMatchObject({ error: "BAD_ORIGIN" });
    }
    // A listed origin still has to send JSON, which a form cannot.
    for (const type of [
      "text/plain",
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
    ]) {
      const res = await create(
        { "content-type": type, origin: WEB },
        JSON.stringify({ scenario }),
      );
      expect(res.status, type).toBe(415);
    }
  });

  it("ARCH-044: sign-in routes refuse another origin, and the session survives", async () => {
    const cookie = await h.signUp("arch044@example.org");
    for (const [path, body] of [
      ["/api/auth/sign-out", {}],
      ["/api/auth/update-user", { name: "Evil" }],
    ] as const) {
      const res = await fetch(h.url + path, {
        method: "POST",
        headers: { cookie, origin: EVIL, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(res.status, path).toBe(403);
    }
    const me = await fetch(`${h.url}/api/me`, { headers: { cookie } });
    expect(await me.json()).toMatchObject({ name: "Ms. Test" });
  });

  it("ARCH-044: teacher sockets check the origin of the handshake", async () => {
    const game = await h.newGame();
    const auth = { teacherGameId: game.gameId };
    const open: Client<unknown>[] = [];
    const connect = (headers: Record<string, string>) => {
      const client = new Client<unknown>(h.url, auth, {
        cookie: h.cookie,
        ...headers,
      });
      open.push(client);
      return client.ready();
    };
    try {
      await expect(connect({ origin: EVIL })).rejects.toThrow("UNAUTHORIZED");
      await expect(connect({ "sec-fetch-site": "cross-site" })).rejects.toThrow(
        "UNAUTHORIZED",
      );
      const ok = await connect({ origin: WEB });
      expect(ok.latest).toMatchObject({ version: expect.any(Number) });
    } finally {
      for (const client of open) client.socket.disconnect();
    }
  });

  // Better Auth checks the origin of its routes but not the body type, so
  // the server lets only JSON through to it, even from a listed origin.
  it("ARCH-044: sign-in and sign-out take only JSON, even from a listed origin", async () => {
    const email = "arch044-json@example.org";
    const password = "correct horse battery";
    const cookie = await h.signUp(email);
    const auth = (
      path: string,
      headers: Record<string, string>,
      body?: string,
    ) =>
      fetch(`${h.url}/api/auth${path}`, {
        method: "POST",
        headers: { origin: WEB, ...headers },
        body,
      });

    // A form-encoded sign-in, which any site's form can send, starts no session.
    for (const type of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "text/plain",
    ]) {
      const res = await auth(
        "/sign-in/email",
        { "content-type": type },
        new URLSearchParams({ email, password }).toString(),
      );
      expect(res.status, type).toBe(415);
      expect(res.headers.getSetCookie(), type).toEqual([]);
    }

    // A sign-out with no body, or a form body, leaves the session alone.
    for (const headers of [
      {},
      { "content-type": "application/x-www-form-urlencoded" },
    ] as Record<string, string>[]) {
      const res = await auth("/sign-out", { cookie, ...headers });
      expect(res.status, JSON.stringify(headers)).toBe(415);
    }
    const me = await fetch(`${h.url}/api/me`, { headers: { cookie } });
    expect(me.status).toBe(200);

    // JSON, as the web client sends it, still works both ways.
    const json = { "content-type": "application/json" };
    const signIn = await auth(
      "/sign-in/email",
      json,
      JSON.stringify({ email, password }),
    );
    expect(signIn.status).toBe(200);
    expect(signIn.headers.getSetCookie()).not.toEqual([]);
    const signOut = await auth("/sign-out", { cookie, ...json }, "{}");
    expect(signOut.status).toBe(200);
    const after = await fetch(`${h.url}/api/me`, { headers: { cookie } });
    expect(after.status).toBe(401);
  });
});

describe("tables (ARCHITECTURE §7)", () => {
  it("ARCH-050: the tables, players.role defaulting to seat, and teams with events kept until their game goes", async () => {
    const tables = await h.db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public'`,
    );
    const names = tables.rows.map((r) => r.table_name);
    for (const name of [
      "games",
      "teams",
      "players",
      "game_roles",
      "snapshots",
      "events",
      // Better Auth
      "user",
      "session",
      "account",
      "verification",
    ]) {
      expect(names).toContain(name);
    }

    const game = await makeGame(h.db);
    const team = await makeTeam(h.db, game.game_id);
    const player = await makePlayer(h.db, game.game_id, {
      team_id: team.team_id,
    });
    expect(player.role).toBe("seat");
    await makeEvent(h.db, game.game_id, { team_id: team.team_id });
    await expectDbError(
      h.db.delete(teams).where(eq(teams.team_id, team.team_id)),
      PG.FOREIGN_KEY,
    );
    await h.db.delete(games).where(eq(games.game_id, game.game_id));
    expect(
      await h.db.select().from(teams).where(eq(teams.game_id, game.game_id)),
    ).toEqual([]);
    expect(
      await h.db.select().from(events).where(eq(events.game_id, game.game_id)),
    ).toEqual([]);
  });
});
