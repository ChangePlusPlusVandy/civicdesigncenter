// The main game's HTTP API (ARCHITECTURE §8; the contract is
// packages/shared/src/api.ts). Mount it at /api, before any body parser:
// creating a game takes a larger body than other routes.

import type { IncomingHttpHeaders } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import express, { type RequestHandler, type Router } from "express";
import {
  CreateGameSchema,
  EXPORT_FILES,
  type GameDetails,
  type GameEventRow,
  type GameEventsResponse,
  type GamesResponse,
  type GameSummary,
  type MeResponse,
  type Scenario,
  type ScenariosResponse,
} from "@cs/shared";
import { isTrustedRequest, type OriginCheck } from "../cors.ts";
import {
  events,
  game_roles,
  games as gameRows,
  players,
  teams,
} from "../db/drizzle-schema.ts";
import { HttpError, jsonErrors } from "../http-error.ts";
import { isGameId, ownsGame } from "./access.ts";
import { createGame } from "./create-game.ts";
import { exportCsv } from "./export.ts";
import { joiner, type JoinOptions } from "./join.ts";
import { projectorKey } from "./projector.ts";
import { builtInScenarios, getScenario, scenarioOf } from "./scenarios.ts";

export type GameRouterOptions = JoinOptions & {
  teacherOf: (headers: IncomingHttpHeaders) => Promise<MeResponse | null>;
  isAllowedOrigin: OriginCheck;
};

const EVENTS_PER_PAGE = 200;
const MAX_ISSUES = 50;

export function gameRouter(options: GameRouterOptions): Router {
  const { getDb, secret, teacherOf, isAllowedOrigin } = options;
  const router = express.Router();
  const join = joiner(options);

  const signedIn = async (headers: IncomingHttpHeaders) => {
    const teacher = await teacherOf(headers);
    if (!teacher) {
      throw new HttpError(401, "UNAUTHORIZED", "Sign in to continue.");
    }
    return teacher;
  };

  // ARCH-041. Someone else's game looks the same as one that isn't there.
  const ownGame = async (headers: IncomingHttpHeaders, rawId: unknown) => {
    const teacher = await signedIn(headers);
    const gameId = Number(rawId);
    const db = await getDb();
    if (!isGameId(gameId) || !(await ownsGame(db, gameId, teacher.id))) {
      throw new HttpError(404, "NO_GAME", "No game, or not your game.");
    }
    return { db, gameId };
  };

  const details = async (gameId: number): Promise<GameDetails> => {
    const db = await getDb();
    const [row] = await db
      .select(gameColumns)
      .from(gameRows)
      .where(eq(gameRows.game_id, gameId));
    if (!row) throw new Error("NO_GAME_ROW");
    return {
      ...summary(row),
      projectorKey: projectorKey(secret, row.game),
      scenario: scenarioOf({
        scenarioId: row.game.scenario_id,
        scenario: row.game.scenario,
      }),
    };
  };

  router.get("/me", async (req, res) => {
    const body: MeResponse = await signedIn(req.headers);
    res.json(body);
  });

  router.get("/scenarios", async (req, res) => {
    await signedIn(req.headers);
    const body: ScenariosResponse = { scenarios: builtInScenarios };
    res.json(body);
  });

  router.get("/games", async (req, res) => {
    const teacher = await signedIn(req.headers);
    const db = await getDb();
    const rows = await db
      .select(gameColumns)
      .from(gameRows)
      .innerJoin(
        game_roles,
        and(
          eq(game_roles.game_id, gameRows.game_id),
          eq(game_roles.user_id, teacher.id),
          eq(game_roles.role, "owner"),
        ),
      )
      .orderBy(desc(gameRows.created_at), desc(gameRows.game_id));
    const body: GamesResponse = { games: rows.map(summary) };
    res.json(body);
  });

  router.post(
    "/games",
    fromOurPages(isAllowedOrigin),
    express.json({ limit: "256kb" }),
    async (req, res) => {
      const teacher = await signedIn(req.headers);
      const parsed = CreateGameSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "INVALID_SCENARIO",
          "Some of the game's settings don't work together.",
          parsed.error.issues.slice(0, MAX_ISSUES).map(({ path, message }) => ({
            // "start.round", not "scenario.start.round" (ApiError)
            path: (path[0] === "scenario" ? path.slice(1) : path).join("."),
            message,
          })),
        );
      }
      const gameId = await createGame(
        await getDb(),
        parsed.data.scenario,
        teacher.id,
      );
      res.status(201).json(await details(gameId));
    },
  );

  router.get("/games/:gameId", async (req, res) => {
    const { gameId } = await ownGame(req.headers, req.params.gameId);
    res.json(await details(gameId));
  });

  router.get("/games/:gameId/events", async (req, res) => {
    const { db, gameId } = await ownGame(req.headers, req.params.gameId);
    const { after } = req.query;
    if (after !== undefined && !/^\d{1,9}$/.test(String(after))) {
      throw new HttpError(400, "BAD_REQUEST", "`after` must be a number.");
    }
    const query = db
      .select({ event: events, city: teams.city_key })
      .from(events)
      .leftJoin(teams, eq(teams.team_id, events.team_id))
      .limit(EVENTS_PER_PAGE);
    const rows =
      after === undefined
        ? (
            await query
              .where(eq(events.game_id, gameId))
              .orderBy(desc(events.seq))
          ).reverse()
        : await query
            .where(
              and(eq(events.game_id, gameId), gt(events.seq, Number(after))),
            )
            .orderBy(asc(events.seq));
    const body: GameEventsResponse = { events: rows.map(eventRow) };
    res.json(body);
  });

  router.get("/games/:gameId/export/:file", async (req, res) => {
    const { db, gameId } = await ownGame(req.headers, req.params.gameId);
    const file = EXPORT_FILES.find((name) => name === req.params.file);
    if (!file) throw new HttpError(404, "NOT_FOUND", "Unknown export.");
    const { roomCode, scenario } = await details(gameId);
    res.type("text/csv").attachment(`citysettlers-${roomCode}-${file}`);
    await pipeline(Readable.from(exportCsv(file, db, gameId, scenario)), res);
  });

  // No session: the room code, and the PIN on a re-join, are the proof.
  router.post("/games/:code/join", express.json(), async (req, res) => {
    const body = await join(req.params.code, req.body, req.ip ?? "");
    res.status(201).json(body);
  });

  router.use(jsonErrors);
  return router;
}

// A route that acts on the session cookie takes JSON only, which other
// sites' forms cannot send, and only from our own pages.
function fromOurPages(isAllowedOrigin: OriginCheck): RequestHandler {
  return (req, _res, next) => {
    if (!isTrustedRequest(isAllowedOrigin, req.headers)) {
      throw new HttpError(403, "BAD_ORIGIN", "This page can't do that.");
    }
    if (!req.is("application/json")) {
      throw new HttpError(415, "BAD_REQUEST", "Send JSON.");
    }
    next();
  };
}

const gameColumns = {
  game: gameRows,
  // Kicked players are not counted.
  players: sql<number>`(
    select count(*)::int from ${players}
    where ${players.game_id} = ${gameRows.game_id}
      and ${players.kicked_at} is null
  )`,
};
type GameRow = { game: typeof gameRows.$inferSelect; players: number };

function summary(row: GameRow): GameSummary {
  const { game } = row;
  return {
    gameId: game.game_id,
    roomCode: game.room_code,
    // Read without parsing the whole scenario: a list can hold many games.
    scenarioName:
      ((game.scenario as Scenario | null) ?? getScenario(game.scenario_id))
        ?.name ?? game.scenario_id,
    phase: game.phase,
    paused: game.paused,
    players: row.players,
    createdAt: game.created_at.toISOString(),
  };
}

function eventRow(row: {
  event: typeof events.$inferSelect;
  city: string | null;
}): GameEventRow {
  const { event } = row;
  return {
    seq: event.seq,
    type: event.type,
    outcome: event.outcome,
    errorCode: event.error_code,
    actorType: event.actor_type,
    participant: event.participant_id,
    city: row.city,
    round: event.round,
    phase: event.phase,
    at: event.server_timestamp.toISOString(),
    payload: event.payload as GameEventRow["payload"],
  };
}
