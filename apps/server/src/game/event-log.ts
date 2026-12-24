// Writing and reading back the event log (EVENTS §3) for the pipeline.

import { and, asc, eq, isNull, max, or } from "drizzle-orm";
import type { Actor } from "@cs/engine";
import type { ActionReply } from "@cs/shared";
import {
  eventActors,
  type ActorType,
  type EventPayload,
  type EventType,
} from "@cs/shared/catalog";
import { events, snapshots, teams } from "../db/drizzle-schema.ts";
import { parseEvent } from "../db/log.ts";
import type { Db } from "../realtime/index.ts";
import type { LoadedGame } from "./active-games.ts";
import type { Tx } from "./create-game.ts";

export type CatalogEvent = {
  [T in EventType]: { type: T; payload: EventPayload<T> };
}[EventType];

// Thrown inside a transaction when the snapshot is not at the version the
// action was computed from (ARCH-013). Throwing rolls the transaction back.
export class VersionConflict extends Error {
  override name = "VERSION_CONFLICT";
}

// The action a set of events comes from.
export type Cause = {
  game: LoadedGame;
  actor: Actor;
  intentType: string;
  clientActionId: string | null;
};

// Writes one action's events with the next gapless `seq`, each validated
// against the catalog (EVT-010, EVT-028). Hold the snapshot row's lock
// first: it orders the seq read below.
export async function insertEvents(
  tx: Tx,
  cause: Cause,
  version: number,
  rows: readonly CatalogEvent[],
  errorCode: string | null = null,
) {
  if (rows.length === 0) return;
  const { game, actor } = cause;
  const teamRows = await tx
    .select({ id: teams.team_id, city: teams.city_key })
    .from(teams)
    .where(eq(teams.game_id, game.gameId));
  const [last] = await tx
    .select({ seq: max(events.seq) })
    .from(events)
    .where(eq(events.game_id, game.gameId));
  const first = (last?.seq ?? 0) + 1;

  await tx.insert(events).values(
    rows.map((event, i) => {
      // Rejected attempts are the sender's (EVT-003).
      const actorType = errorCode === null ? actorOf(event, cause) : actor.kind;
      const isPlayer = actorType === "player" && actor.kind === "player";
      // EVT-005: a player's events carry the acting team; other events, the
      // team they concern. Payloads keep city ids (EVT-011).
      const city = isPlayer ? actor.cityId : cityOf(event);
      return {
        ...parseEvent({
          ...event,
          game_id: game.gameId,
          round: game.state.round,
          phase: game.phase,
          team_id: teamRows.find((t) => t.city === city)?.id ?? null,
          actor_type: actorType,
          participant_id: isPlayer ? actor.participantId : null,
          teacher_id:
            actorType === "teacher" && actor.kind === "teacher"
              ? actor.teacherId
              : null,
          outcome: errorCode === null ? "applied" : "rejected",
          error_code: errorCode,
          client_action_id: cause.clientActionId,
          server_timestamp: new Date(),
        }),
        seq: first + i,
        version,
      };
    }),
  );
}

// EVT-025, EVT-028: the sender when the catalog lists them for the type,
// otherwise the system. Two types depend on more than that.
function actorOf(event: CatalogEvent, { actor, intentType }: Cause): ActorType {
  switch (event.type) {
    case "auction.lot_added": // drawn by a phase change, or the teacher's
      return intentType === "addLot" ? "teacher" : "system";
    case "game.ended": // EVT-029
      return event.payload.reason === "teacher" ? "teacher" : "system";
    default:
      return eventActors[event.type].includes(actor.kind)
        ? actor.kind
        : "system";
  }
}

function cityOf(event: CatalogEvent): string | null {
  switch (event.type) {
    case "teacher.team_assigned":
      return event.payload.after ?? event.payload.before;
    case "trade.gift_sent":
      return event.payload.fromTeam;
    default:
      return "team" in event.payload ? event.payload.team : null;
  }
}

// ARCH-012: the ack an earlier action with this clientActionId got, rebuilt
// from the events it wrote; null when the id is new. Refusals that are not
// logged (ARCH-019, ARCH-081) leave nothing to find, so a retry of one is
// checked again and refused again; it changed nothing either way.
export async function loggedResult(
  db: Db,
  gameId: number,
  sender: { participantId: string } | { teacherId: string },
  clientActionId: string,
): Promise<ActionReply | null> {
  const [row] = await db
    .select({
      outcome: events.outcome,
      errorCode: events.error_code,
      version: events.version,
    })
    .from(events)
    .where(
      and(
        eq(events.game_id, gameId),
        eq(events.client_action_id, clientActionId),
        "participantId" in sender
          ? eq(events.participant_id, sender.participantId)
          : // System rows too: only a teacher's action produces them, and one
            // that ends the game on its own (RULE-090) produces nothing else.
            and(
              isNull(events.participant_id),
              or(
                isNull(events.teacher_id),
                eq(events.teacher_id, sender.teacherId),
              ),
            ),
      ),
    )
    .orderBy(asc(events.seq))
    .limit(1);
  if (!row) return null;
  return row.outcome === "applied"
    ? { ok: true, version: row.version }
    : { ok: false, code: row.errorCode ?? "INTERNAL" };
}

// ARCH-013 for a rejected attempt: its event records the version it was
// checked against, so that version must still be current. Locks the
// snapshot row until the transaction ends.
export async function expectVersion(tx: Tx, gameId: number, expected: number) {
  const [row] = await tx
    .select({ version: snapshots.version })
    .from(snapshots)
    .where(eq(snapshots.game_id, gameId))
    .for("update");
  if (row?.version !== expected) throw new VersionConflict();
}
