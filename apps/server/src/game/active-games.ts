// The games this server holds in memory (ARCH-053) and their per-game locks
// (ARCH-011). The action pipeline reads a game's state and version from here
// instead of the database, and writes them back after each commit. Every
// state write goes through the pipeline (ARCH-010), so the in-memory copy is
// current unless another process wrote the snapshot; the conditional update
// (ARCH-013) catches that case and the pipeline evicts and reloads the game.
// An ended game is never kept: its state is final, so each read loads it
// from the snapshot (ARCH-053).

import { Mutex } from "async-mutex";
import { eq, ne } from "drizzle-orm";
import type { GameState } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { games, snapshots } from "../db/drizzle-schema.ts";
import { errorKind, type Db, type SnapshotLoader } from "../realtime/index.ts";
import { scenarioOf } from "./scenarios.ts";

export type LoadedGame = {
  gameId: number;
  scenarioId: string;
  // The game's own scenario, parsed once here.
  scenario: Scenario;
  phase: (typeof games.$inferSelect)["phase"];
  state: GameState;
  version: number;
};

const columns = {
  gameId: games.game_id,
  scenarioId: games.scenario_id,
  scenario: games.scenario,
  phase: games.phase,
  state: snapshots.state,
  version: snapshots.version,
};

export class ActiveGames {
  private readonly games = new Map<number, LoadedGame>();
  // `users` counts the tasks holding or waiting for the lock, so a lock is
  // dropped only when nothing can still run under it.
  private readonly locks = new Map<number, { mutex: Mutex; users: number }>();
  // How many times set() has unloaded an ended game.
  private unloads = 0;

  constructor(private readonly getDb: () => Promise<Db> | Db) {}

  // ARCH-011: runs `task` once every earlier task for the same game has
  // settled. Tasks for different games run concurrently. The lock of a game
  // not in memory (an ended game, ARCH-053) is dropped once its last task
  // settles.
  async runExclusive<T>(gameId: number, task: () => Promise<T>): Promise<T> {
    let lock = this.locks.get(gameId);
    if (!lock) {
      lock = { mutex: new Mutex(), users: 0 };
      this.locks.set(gameId, lock);
    }
    lock.users++;
    try {
      return await lock.mutex.runExclusive(task);
    } finally {
      lock.users--;
      if (lock.users === 0 && !this.games.has(gameId)) {
        this.locks.delete(gameId);
      }
    }
  }

  // ARCH-053: loads every game whose phase is not `ended` from its latest
  // snapshot. Returns how many games it loaded.
  // A game that cannot be read is skipped, so it does not keep the others
  // from loading.
  async rehydrate(): Promise<number> {
    const db = await this.getDb();
    const rows = await db
      .select(columns)
      .from(games)
      .innerJoin(snapshots, eq(snapshots.game_id, games.game_id))
      .where(ne(games.phase, "ended"));
    let loaded = 0;
    for (const row of rows) {
      try {
        this.keepNewer(toLoaded(row));
        loaded++;
      } catch (error) {
        console.error(`game ${row.gameId} not loaded:`, errorKind(error));
      }
    }
    return loaded;
  }

  // The game's latest state, from memory or else from the database (a game
  // created after boot, or an ended game). Null when the game has no
  // snapshot.
  async get(gameId: number): Promise<LoadedGame | null> {
    const cached = this.games.get(gameId);
    if (cached) return cached;
    const unloads = this.unloads;
    const db = await this.getDb();
    const [row] = await db
      .select(columns)
      .from(games)
      .innerJoin(snapshots, eq(snapshots.game_id, games.game_id))
      .where(eq(games.game_id, gameId))
      .limit(1);
    if (!row) return null;
    const game = toLoaded(row);
    // A game unloaded during this read may have ended after the row was
    // read, so the row is not kept (ARCH-053).
    if (this.unloads !== unloads) return game;
    // A concurrent load may have finished first; never replace a newer state.
    return this.keepNewer(game);
  }

  has(gameId: number): boolean {
    return this.games.has(gameId);
  }

  // Stores the state the pipeline has just committed. ARCH-053: the action
  // that ends a game unloads it instead.
  set(game: LoadedGame) {
    if (game.phase !== "ended") {
      this.games.set(game.gameId, game);
      return;
    }
    this.games.delete(game.gameId);
    this.unloads++;
  }

  // Drops a game whose in-memory copy may be stale (ARCH-013), so the next
  // get() reloads it.
  evict(gameId: number) {
    this.games.delete(gameId);
  }

  // A SnapshotLoader for Realtime that answers from memory (ARCH-021).
  snapshotLoader(): SnapshotLoader {
    return (gameId) => this.get(gameId);
  }

  private keepNewer(game: LoadedGame): LoadedGame {
    const cached = this.games.get(game.gameId);
    if (cached && cached.version >= game.version) return cached;
    if (game.phase === "ended") this.games.delete(game.gameId);
    else this.games.set(game.gameId, game);
    return game;
  }
}

function toLoaded(row: {
  gameId: number;
  scenarioId: string;
  scenario: unknown;
  phase: LoadedGame["phase"];
  state: unknown;
  version: number;
}): LoadedGame {
  return {
    ...row,
    scenario: scenarioOf(row),
    state: row.state as GameState,
  };
}
