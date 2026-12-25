// Join codes for new games: never one still held by a game waiting to be
// saved, or that game's retried save would overwrite the new one, and never
// one a saved game used, or the two games' rows and logs would mix.

import { afterEach, describe, expect, it, vi } from "vitest";
import { Sandbox } from "./index.ts";
import type { LoggedEvent } from "@cs/idle";
import { MemoryStore, type SavedGame } from "./store.ts";

// Values randomInt returns before it goes back to being random.
const forced = vi.hoisted(() => [] as number[]);
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:crypto")>();
  return {
    ...real,
    randomInt: (...args: Parameters<typeof real.randomInt>) =>
      forced.length > 0 ? forced.shift() : real.randomInt(...args),
  };
});

class FailsOnce extends MemoryStore {
  failNext = false;
  override async saveGame(game: SavedGame) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("database away");
    }
    return super.saveGame(game);
  }
}

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0)) await step();
  forced.length = 0;
});

describe("new game codes", () => {
  it("skips the code of a swept game that hasn't saved yet", async () => {
    const store = new FailsOnce();
    const sandbox = new Sandbox({ store, tickMs: 0 });
    cleanup.push(() => sandbox.close());
    forced.push(0, 0, 0, 0, 0);
    const old = await sandbox.create(2);
    expect(old.code).toBe("AAAAA");
    await sandbox.save();
    old.join("Ana");
    old.lastActivity = 0;
    store.failNext = true;

    // Sweeps the old game (its save fails), then draws its code first.
    forced.push(0, 0, 0, 0, 0);
    const fresh = await sandbox.create(2);
    expect(fresh.code).not.toBe("AAAAA");
    await sandbox.save();
    await sandbox.save();
    const saved = (await store.loadGames(-1)).find((g) => g.code === "AAAAA");
    expect(saved?.players.map((player) => player.name)).toEqual(["Ana"]);
  });

  it("skips a code that only the store still holds", async () => {
    const store = new MemoryStore();
    // A swept game's row and a log whose game row was never saved.
    await store.saveGame({ code: "AAAAA" } as SavedGame);
    await store.appendEvents("BBBBB", [{ seq: 1 } as LoggedEvent]);
    const sandbox = new Sandbox({ store, tickMs: 0 });
    cleanup.push(() => sandbox.close());

    forced.push(0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2);
    const room = await sandbox.create(2);
    expect(room.code).toBe("CCCCC");
    expect(forced).toEqual([]);
  });
});
