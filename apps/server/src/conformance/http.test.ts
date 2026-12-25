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
import { startServer, type Harness } from "./harness.ts";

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
