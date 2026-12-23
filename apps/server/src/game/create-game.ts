// Creating a game: its row with a room code, one team per scenario city, and
// the snapshot every game needs before a client connects (ARCH-021,
// ARCH-052).

import { randomInt } from "node:crypto";
import { createInitialState, type GameState } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { game_roles, games, snapshots, teams } from "../db/drizzle-schema.ts";
import type { Db } from "../realtime/index.ts";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// No 0/O or 1/I, so a code read off the projector is typed right.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5; // REQ-010: 4–8 characters [A-Z0-9]
const CODE_TRIES = 5;
const TEAM_NAME_LENGTH = 20; // teams.name

export const randomCode = (length: number) =>
  Array.from(
    { length },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join("");

export const randomSeed = () => randomInt(2 ** 32); // uint32 (EVENTS §5.1)

// Creates a teacher's game in the lobby and returns its id.
export async function createGame(
  db: Db,
  scenario: Scenario,
  teacherId: string,
): Promise<number> {
  const state = createInitialState(scenario, randomSeed());
  for (let tries = 1; ; tries++) {
    try {
      return await db.transaction(async (tx) => {
        const { game } = await insertGame(tx, {
          scenario,
          state,
          roomCode: randomCode(CODE_LENGTH),
        });
        await tx
          .insert(game_roles)
          .values({ game_id: game.game_id, user_id: teacherId });
        return game.game_id;
      });
    } catch (error) {
      if (!violates(error, "games_room_code_unique") || tries >= CODE_TRIES) {
        throw error;
      }
    }
  }
}

export async function insertGame(
  tx: Tx,
  options: { scenario: Scenario; state: GameState; roomCode: string },
) {
  const { scenario, state, roomCode } = options;
  const [game] = await tx
    .insert(games)
    .values({
      scenario_id: scenario.id,
      scenario,
      room_code: roomCode,
      rng_seed: state.seed,
      phase: state.phase, // ARCH-055
    })
    .returning({ game_id: games.game_id, room_code: games.room_code });
  if (!game) throw new Error("NO_GAME_ROW");

  const rows = await tx
    .insert(teams)
    .values(
      scenario.cities.map((city) => ({
        game_id: game.game_id,
        name: [...city.name].slice(0, TEAM_NAME_LENGTH).join(""),
        city_key: city.id, // ARCH-017
      })),
    )
    .returning({ team_id: teams.team_id, city_key: teams.city_key });
  await tx
    .insert(snapshots)
    .values({ game_id: game.game_id, version: 0, state });
  return { game, teamIds: new Map(rows.map((t) => [t.city_key, t.team_id])) };
}

// Whether a query failed on this unique constraint. Drizzle wraps the
// driver's error.
export function violates(error: unknown, constraint: string): boolean {
  const cause = (error as { cause?: { constraint?: unknown } } | null)?.cause;
  return cause?.constraint === constraint;
}
