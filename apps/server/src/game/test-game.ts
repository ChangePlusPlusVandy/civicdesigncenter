// A started game with one seat per city, for the server tests. Not used by the
// server itself.

import { eq } from "drizzle-orm";
import { createInitialState, reduce, type Actor } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { games, players } from "../db/drizzle-schema.ts";
import { hashToken, newToken } from "../db/tokens.ts";
import type { Db } from "../realtime/index.ts";
import { insertGame, randomCode, randomSeed } from "./create-game.ts";
import { insertEvents } from "./event-log.ts";
import { projectorKey } from "./projector.ts";
import { DEFAULT_SCENARIO_ID, getScenario } from "./scenarios.ts";

export type TestGame = {
  roomCode: string;
  projectorKey: string;
  seats: { cityId: string; cityName: string; token: string }[];
};

const TEACHER: Actor = { kind: "teacher", teacherId: "test" };
const CODE_LENGTH = 6; // REQ-010: 4–8 characters [A-Z0-9]

// Creates the game, its teams, one seat per team and the snapshot, already
// started. One transaction, so a failure leaves nothing behind.
export async function createTestGame(
  db: Db,
  projectorSecret: string,
  scenarioId = DEFAULT_SCENARIO_ID,
): Promise<TestGame> {
  const scenario = getScenario(scenarioId);
  if (!scenario) throw new Error("UNKNOWN_SCENARIO");
  const start = startGame(scenario, randomSeed());

  return db.transaction(async (tx) => {
    const { game, teamIds } = await insertGame(tx, {
      scenario,
      state: start.state,
      roomCode: randomCode(CODE_LENGTH),
    });
    const seats = scenario.cities.map((city) => ({
      cityId: city.id,
      cityName: city.name,
      token: newToken(),
    }));
    await tx.insert(players).values(
      seats.map((seat) => ({
        game_id: game.game_id,
        team_id: teamIds.get(seat.cityId)!,
        // A fixed seat label, not a person's name (EVT-008).
        username: `seat-${seat.cityId}`,
        token_hash: hashToken(seat.token), // ARCH-030: only the hash is stored
      })),
    );
    await tx
      .update(games)
      .set({ started_at: new Date() })
      .where(eq(games.game_id, game.game_id));
    await insertEvents(
      tx,
      {
        game: {
          gameId: game.game_id,
          scenarioId: scenario.id,
          scenario,
          phase: start.initial.phase,
          state: start.initial,
          version: 0,
        },
        actor: TEACHER,
        intentType: "startGame",
        clientActionId: null,
      },
      0,
      start.events,
    );

    return {
      roomCode: game.room_code,
      projectorKey: projectorKey(projectorSecret, game),
      seats,
    };
  });
}

// The game starts running, because the lobby does not allow gifts
// (GAME-RULES §3). The start is logged like any other
// action, at version 0 (the snapshot every game starts with already holds
// it), so the log rebuilds the game in the auction.
function startGame(scenario: Scenario, seed: number) {
  const initial = createInitialState(scenario, seed);
  const result = reduce(scenario, initial, {
    type: "startGame",
    payload: {},
    actor: TEACHER,
    at: Date.now(),
  });
  if (!result.ok) throw new Error(result.error.code);
  return { initial, state: result.state, events: result.events };
}
