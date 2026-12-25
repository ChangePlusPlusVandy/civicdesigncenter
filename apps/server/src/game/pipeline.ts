// The action pipeline (ARCHITECTURE §4): take the game's lock, validate the
// intent, de-duplicate it, check who may send it, run the engine (or plan
// the moderation), write the event(s) and the snapshot in one transaction,
// broadcast every audience's projection, then ack.

import { and, eq } from "drizzle-orm";
import { reduce, type Action, type Actor, type GameState } from "@cs/engine";
import {
  can,
  ModerationIntentSchema,
  parseActionMessage,
  type ActionReply,
  type ClientIntent,
  type ModerationIntent,
} from "@cs/shared";
import { games as gameRows, snapshots } from "../db/drizzle-schema.ts";
import type { ActionHandler, Db, SocketSession } from "../realtime/index.ts";
import { errorKind } from "../realtime/index.ts";
import { ownsGame } from "./access.ts";
import { ActiveGames, type LoadedGame } from "./active-games.ts";
import type { Tx } from "./create-game.ts";
import {
  expectVersion,
  insertEvents,
  loggedResult,
  VersionConflict,
  type CatalogEvent,
  type Cause,
} from "./event-log.ts";
import { planModeration, type LiveRoom } from "./moderation.ts";
import { rejectedAttempt } from "./rejected.ts";

type ParsedMessage = { clientActionId: string; intent: ClientIntent };

export type PipelineOptions = {
  getDb: () => Promise<Db> | Db;
  // Realtime.broadcast; called only after the transaction commits.
  broadcast: (gameId: number, state: GameState, version: number) => void;
  // Realtime, for moderation to reach connected players. Omit it when there
  // are no sockets.
  live?: () => LiveRoom;
  // SESSION_SECRET, which keys the PIN that resetSeat issues.
  secret?: string | undefined;
  // The games held in memory and their locks (ARCH-011, ARCH-053). Pass the
  // instance the server rehydrated on boot; a fresh one by default.
  games?: ActiveGames;
  // Server clock (epoch ms), the engine's only source of time (RULE-002).
  now?: () => number;
};

// How many times one action is tried when the snapshot's version moved
// under it (ARCH-013): the first try, and one retry on the reloaded state.
const MAX_ATTEMPTS = 2;

// What an action does, before anything is written.
type Plan =
  | {
      ok: true;
      state: GameState;
      events: readonly CatalogEvent[];
      write?: (tx: Tx) => Promise<unknown>;
      announce?: (live: LiveRoom) => void;
      pin?: string;
    }
  // `event` is null when the catalog has no way to log the attempt.
  | { ok: false; code: string; event: CatalogEvent | null };

export function actionPipeline(options: PipelineOptions): ActionHandler {
  const games = options.games ?? new ActiveGames(options.getDb);
  return (session, raw, ack) => {
    // ARCH-011: one action per game at a time, from validation to broadcast.
    games
      .runExclusive(session.gameId, () => handle(options, games, session, raw))
      .then(ack, (error: unknown) => {
        // ARCH-016, ARCH-019: only the error's kind is logged; a query
        // error quotes its parameters (ARCH-082).
        console.error("action failed:", errorKind(error));
        ack({ ok: false, code: "INTERNAL" } satisfies ActionReply);
      });
  };
}

async function handle(
  options: PipelineOptions,
  games: ActiveGames,
  session: SocketSession,
  raw: unknown,
): Promise<ActionReply> {
  // ARCH-019: the projector is read-only (REQ-033). It has no actor the
  // event log can record, so this refusal is not logged.
  if (session.kind === "projector") return { ok: false, code: "FORBIDDEN" };

  // ARCH-081. Not logged: the catalog has no event type for a message that
  // fails validation (ARCHITECTURE §4, open question).
  const message = parseActionMessage(raw);
  if (!message) return { ok: false, code: "INVALID" };

  // Kicked or replaced while this action waited for the lock.
  if (session.kind === "player" && session.revoked) {
    return { ok: false, code: "FORBIDDEN" };
  }

  const db = await options.getDb();
  // ARCH-012: a retry returns the original result and changes nothing.
  const original = await loggedResult(
    db,
    session.gameId,
    session,
    message.clientActionId,
  );
  if (original) return original;

  // ARCH-019: a seat without a team has no city to act for (ARCH-027), and
  // no team for a rejected event's envelope (EVT-005), so this refusal is
  // not logged.
  const actor = actorOf(session);
  if (!actor) return { ok: false, code: "FORBIDDEN" };

  for (let attempt = 1; ; attempt++) {
    // ARCH-053: the in-memory state, loaded from the snapshot on a miss.
    const game = await games.get(session.gameId);
    if (!game) throw new Error("NO_SNAPSHOT");
    try {
      return await apply(options, games, game, session, actor, message);
    } catch (error) {
      if (!(error instanceof VersionConflict)) throw error;
      // ARCH-013: the snapshot moved under the in-memory copy and nothing
      // was written. Reload it and run the action on the newer state.
      games.evict(session.gameId);
      if (attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}

type ActingSession = Exclude<SocketSession, { kind: "projector" }>;

function actorOf(session: ActingSession): Actor | null {
  if (session.kind === "teacher") {
    return { kind: "teacher", teacherId: session.teacherId };
  }
  const { participantId, teamId, cityId } = session; // ARCH-017
  return teamId === null || cityId === null
    ? null
    : { kind: "player", participantId, cityId };
}

// Runs one validated intent against `game` and writes its result.
async function apply(
  options: PipelineOptions,
  games: ActiveGames,
  game: LoadedGame,
  session: ActingSession,
  actor: Actor,
  { intent, clientActionId }: ParsedMessage,
): Promise<ActionReply> {
  const { getDb, broadcast, live, now = Date.now } = options;
  const db = await getDb();
  const at = now();
  const cause: Cause = {
    game,
    actor,
    intentType: intent.type,
    clientActionId,
  };

  // ARCH-015, ARCH-041: who may send it is checked before what it does.
  const allowed =
    session.kind === "teacher"
      ? await ownsGame(db, game.gameId, session.teacherId)
      : !isModeration(intent) && can(session.role, intent.type);
  const plan = isModeration(intent)
    ? await planFor(options, db, game, intent, allowed)
    : planAction(game, intent, actor, at, allowed);

  if (!plan.ok) {
    const { code, event } = plan;
    // ARCH-014, EVT-003: one rejected row in its own transaction; the state
    // and the version stay as they are.
    if (event) {
      await db.transaction(async (tx) => {
        await expectVersion(tx, game.gameId, game.version);
        await insertEvents(tx, cause, game.version, [event], code);
      });
    }
    return { ok: false, code };
  }

  const { state } = plan;
  const version = game.version + 1;
  const happened = (type: CatalogEvent["type"]) =>
    plan.events.some((event) => event.type === type);
  await db.transaction(async (tx) => {
    // ARCH-013: conditional on the version the action was computed from.
    // It runs first, so its row lock also orders the seq of the events.
    const updated = await tx
      .update(snapshots)
      .set({ state, version, updated_at: new Date() })
      .where(
        and(
          eq(snapshots.game_id, game.gameId),
          eq(snapshots.version, game.version),
        ),
      )
      .returning({ version: snapshots.version });
    if (updated.length === 0) throw new VersionConflict();
    await plan.write?.(tx);
    await insertEvents(tx, cause, version, plan.events);
    // ARCH-055: games.phase and games.paused mirror the snapshot, in the same
    // transaction.
    await tx
      .update(gameRows)
      .set({
        phase: state.phase,
        paused: state.paused,
        ...(happened("game.started") && { started_at: new Date(at) }),
        ...(happened("game.ended") && { ended_at: new Date(at) }),
      })
      .where(eq(gameRows.game_id, game.gameId));
  });
  games.set({ ...game, state, phase: state.phase, version });

  // ARCH-019, ARCH-021: only after the commit. The action is saved, so a
  // failure here is logged and the ack still reports success; clients get
  // the state on their next (re)connect. A failed roster update does not
  // keep the new version from the clients.
  if (live && isModeration(intent)) {
    try {
      plan.announce?.(live());
      await live().rosterChanged(game.gameId);
    } catch (error) {
      console.error("roster update failed:", errorKind(error));
    }
  }
  try {
    broadcast(game.gameId, state, version);
  } catch (error) {
    console.error("broadcast failed:", errorKind(error));
  }
  return {
    ok: true,
    version,
    ...(plan.pin !== undefined && { pin: plan.pin }),
  };
}

function planAction(
  game: LoadedGame,
  intent: Exclude<ClientIntent, ModerationIntent>,
  actor: Actor,
  at: number,
  allowed: boolean,
): Plan {
  const result = allowed
    ? reduce(game.scenario, game.state, {
        ...intent,
        actor,
        at,
      } satisfies Action)
    : ({ ok: false, error: { code: "FORBIDDEN" } } as const);
  return result.ok
    ? result
    : {
        ok: false,
        code: result.error.code,
        event: rejectedAttempt(intent, actor, game, at),
      };
}

// Moderation leaves the engine's state as it is. It works in every phase but
// `ended`, when the game's records are final.
async function planFor(
  { secret }: PipelineOptions,
  db: Db,
  { gameId, state }: LoadedGame,
  intent: ModerationIntent,
  allowed: boolean,
): Promise<Plan> {
  const denied = !allowed
    ? "FORBIDDEN"
    : state.phase === "ended"
      ? "GAME_ENDED"
      : null;
  const plan = await planModeration(db, gameId, intent, denied, secret);
  return plan.ok ? { ...plan, state, events: [plan.event] } : plan;
}

const MODERATION_TYPES: ReadonlySet<string> = new Set(
  ModerationIntentSchema.options.map((option) => option.shape.type.value),
);

function isModeration(intent: ClientIntent): intent is ModerationIntent {
  return MODERATION_TYPES.has(intent.type);
}
