// TEMPORARY walking-skeleton game creation (#19, ARCH-063). `POST /api/demo/games`
// with `Authorization: Bearer <DEMO_SECRET>` creates a game of the default
// scenario with one seat per city, its snapshot at version 0, and returns
// the seat tokens and the projector key. Disabled unless DEMO_SECRET is set.

import { eq } from "drizzle-orm";
import express, { type Router } from "express";
import { createInitialState, reduce, type Actor } from "@cs/engine";
import type { DemoGameResponse, Scenario } from "@cs/shared";
import { games, players } from "../db/drizzle-schema.ts";
import { hashToken, newToken, secretMatches } from "../db/tokens.ts";
import type { Db } from "../realtime/index.ts";
import { errorKind } from "../realtime/index.ts";
import { insertGame, randomCode, randomSeed } from "./create-game.ts";
import { insertEvents } from "./event-log.ts";
import { projectorKey } from "./projector.ts";
import { DEFAULT_SCENARIO_ID, getScenario } from "./scenarios.ts";

const DEMO_TEACHER: Actor = { kind: "teacher", teacherId: "demo" };
const CODE_LENGTH = 6; // REQ-010: 4–8 characters [A-Z0-9]

// Creates the game, its teams, one seat per team and the snapshot, already
// started. One transaction, so a failure leaves nothing behind.
export async function createDemoGame(
  db: Db,
  projectorSecret: string,
  scenarioId = DEFAULT_SCENARIO_ID,
): Promise<DemoGameResponse> {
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
        actor: DEMO_TEACHER,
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

// The demo has no facilitator, so the game starts running: the lobby does
// not allow gifts (GAME-RULES §3). The start is logged like any other
// action, at version 0 (the snapshot every game starts with already holds
// it), so the log rebuilds the game in the auction.
function startGame(scenario: Scenario, seed: number) {
  const initial = createInitialState(scenario, seed);
  const result = reduce(scenario, initial, {
    type: "startGame",
    payload: {},
    actor: DEMO_TEACHER,
    at: Date.now(),
  });
  if (!result.ok) throw new Error(result.error.code);
  return { initial, state: result.state, events: result.events };
}

function bearerMatches(header: string | undefined, secret: string): boolean {
  const given = header?.startsWith("Bearer ") ? header.slice(7) : "";
  return given.length > 0 && secretMatches(given, secret);
}

export function demoRouter(options: {
  getDb: () => Promise<Db> | Db;
  demoSecret: string;
  projectorSecret: string;
}): Router {
  const router = express.Router();
  router.post("/games", async (req, res) => {
    if (!bearerMatches(req.headers.authorization, options.demoSecret)) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    try {
      const body = await createDemoGame(
        await options.getDb(),
        options.projectorSecret,
      );
      res.status(201).json(body);
    } catch (error) {
      console.error("demo game creation failed:", errorKind(error));
      res.status(500).json({ error: "internal" });
    }
  });
  return router;
}
