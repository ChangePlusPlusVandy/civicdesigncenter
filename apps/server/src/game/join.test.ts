// Joining when the live roster update fails after the player is saved.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "../db/helpers.ts";
import type { Db } from "../realtime/index.ts";
import { ActiveGames } from "./active-games.ts";
import { joiner } from "./join.ts";
import type { LiveRoom } from "./moderation.ts";
import { createTestGame } from "./test-game.ts";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});

describe("joining (ARCH-030)", () => {
  it("still gives the PIN when the roster update fails", async () => {
    const getDb = (): Db => db;
    const game = await createTestGame(db, "secret");
    const live: LiveRoom = {
      rosterChanged: async () => {
        throw new Error("roster load failed");
      },
      movePlayer: () => {},
      disconnectPlayer: () => 0,
    };
    const join = joiner({
      getDb,
      games: new ActiveGames(getDb),
      secret: "secret",
      live: () => live,
    });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const joined = await join(
      game.roomCode,
      { username: "Alice" },
      "198.51.100.1",
    );
    expect(quiet).toHaveBeenCalledWith("roster update failed:", "Error");
    quiet.mockRestore();
    expect(joined.pin).toMatch(/^\d{4}$/);

    // The PIN works, so the student can always come back.
    const again = await join(
      game.roomCode,
      { username: "alice", pin: joined.pin },
      "198.51.100.1",
    );
    expect(again.participantId).toBe(joined.participantId);
  });
});
