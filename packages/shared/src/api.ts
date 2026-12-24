// The main game's HTTP contract (ARCHITECTURE §8) and the room details the
// server adds to every `state` message.

import { z } from "zod";
import { PlayerNameSchema } from "./actions.ts";
import { ScenarioSchema, type Scenario } from "./scenario.ts";

export type ApiError = {
  error: string;
  // Plain words a teacher or student can act on.
  message: string;
  // For INVALID_SCENARIO: where in the scenario, for example "start.round".
  issues?: { path: string; message: string }[];
};

// GET /api/scenarios: the built-in scenarios a teacher starts from.
export type ScenariosResponse = { scenarios: Scenario[] };

// POST /api/games (teacher). The whole scenario, as customized: each game
// keeps its own copy, so later edits never change a running game.
export const CreateGameSchema = z.strictObject({ scenario: ScenarioSchema });
export type CreateGameRequest = z.infer<typeof CreateGameSchema>;

export type GameSummary = {
  gameId: number;
  roomCode: string;
  scenarioName: string;
  phase: "lobby" | "auction" | "build" | "resolve" | "ended";
  paused: boolean;
  players: number;
  createdAt: string; // ISO 8601
};
export type GamesResponse = { games: GameSummary[] };

// POST /api/games and GET /api/games/:gameId (teacher).
export type GameDetails = GameSummary & {
  projectorKey: string;
  scenario: Scenario;
};

// GET /api/games/:gameId/events?after=<seq> (teacher): oldest first, at most
// 200, the newest 200 without `after`. Never holds a username (EVT-008).
export type GameEventRow = {
  seq: number;
  type: string;
  outcome: "applied" | "rejected";
  errorCode: string | null;
  actorType: "player" | "teacher" | "system";
  participant: string | null;
  city: string | null;
  round: number;
  phase: string;
  at: string; // ISO 8601
  payload: Record<string, unknown>;
};
export type GameEventsResponse = { events: GameEventRow[] };

// GET /api/games/:gameId/export/:file (teacher)
export const EXPORT_FILES = ["events.csv", "snapshots.csv"] as const;
export type GameExportFile = (typeof EXPORT_FILES)[number];

// POST /api/games/:code/join (ARCH-030). Without a PIN it creates a player;
// with one it re-joins.
export const JoinGameSchema = z.strictObject({
  username: PlayerNameSchema,
  pin: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
});
export type JoinGameRequest = z.infer<typeof JoinGameSchema>;
export type JoinGameResponse = {
  roomCode: string;
  participantId: string;
  username: string;
  token: string;
  // The student needs it to come back on another device.
  pin: string;
};

// GET /api/me (teacher): 401 when signed out.
export type MeResponse = { id: string; name: string; email: string };

// Better Auth is mounted at /api/auth. Signing up also needs the invite code,
// sent as `inviteCode` in the body of POST /api/auth/sign-up/email.

export type RoomPlayer = {
  participantId: string;
  username: string;
  city: string | null;
  connected: boolean;
};

// Added to every state message. Who gets what:
//   teacher:   every player
//   team:      only the players of the same team
//   projector: no names; `counts` only
export type RoomInfo = {
  roomCode: string;
  locked: boolean;
  // City id -> how many players it has. Players without a team are under "".
  counts: Record<string, number>;
  players: RoomPlayer[];
};
