// Teacher moderation (ARCH-042): changes to the game's players and lock.
// They are rows, not engine state, but they go through the pipeline like
// every action: same lock, same transaction, logged, and a new version.

import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { ModerationIntent } from "@cs/shared";
import { CLOSE_REASON } from "@cs/shared";
import { games, players, teams } from "../db/drizzle-schema.ts";
import { hashPin, hashToken, newPin, newToken } from "../db/tokens.ts";
import type { Db, Realtime } from "../realtime/index.ts";
import type { Tx } from "./create-game.ts";
import type { CatalogEvent } from "./event-log.ts";
import { cleanName } from "./player-names.ts";

// The part of Realtime that carries a change to connected players.
export type LiveRoom = Pick<
  Realtime,
  "rosterChanged" | "movePlayer" | "disconnectPlayer"
>;

export type ModerationPlan =
  | {
      ok: true;
      event: CatalogEvent;
      // Changes the rows, in the action's transaction.
      write: (tx: Tx) => Promise<unknown>;
      // Tells the connected players, after the commit.
      announce?: (live: LiveRoom) => void;
      // resetSeat only.
      pin?: string;
    }
  | { ok: false; event: CatalogEvent; code: string };

// What `intent` would do now. `denied` is a reason found before the intent
// was looked at (not the owner, or the game has ended); the plan then only
// describes the attempt for the log.
export async function planModeration(
  db: Db,
  gameId: number,
  intent: ModerationIntent,
  denied: string | null,
  secret: string | undefined,
): Promise<ModerationPlan> {
  if (intent.type === "lockRoom") {
    const [game] = await db
      .select({ locked: games.locked })
      .from(games)
      .where(eq(games.game_id, gameId));
    const before = game?.locked ?? false;
    const { locked } = intent.payload;
    const event = (after: boolean): CatalogEvent => ({
      type: "teacher.room_locked",
      payload: { before, after },
    });
    if (denied) return { ok: false, code: denied, event: event(before) };
    return {
      ok: true,
      event: event(locked),
      write: (tx) =>
        tx.update(games).set({ locked }).where(eq(games.game_id, gameId)),
    };
  }

  const { participant } = intent.payload;
  const [player] = await db
    .select({ city: teams.city_key })
    .from(players)
    .leftJoin(teams, eq(teams.team_id, players.team_id))
    .where(
      and(
        eq(players.game_id, gameId),
        eq(players.participant_id, participant),
        isNull(players.kicked_at),
      ),
    );
  const city = player?.city ?? null;
  const problem = denied ?? (player ? null : "UNKNOWN_PLAYER");
  const update = (set: Partial<typeof players.$inferInsert>) => (tx: Tx) =>
    tx.update(players).set(set).where(eq(players.participant_id, participant));

  switch (intent.type) {
    case "assignTeam": {
      const to = intent.payload.city;
      const [team] =
        to === null
          ? []
          : await db
              .select({ id: teams.team_id })
              .from(teams)
              .where(and(eq(teams.game_id, gameId), eq(teams.city_key, to)));
      const code = problem ?? (to !== null && !team ? "UNKNOWN_CITY" : null);
      const event = (after: string | null): CatalogEvent => ({
        type: "teacher.team_assigned",
        payload: { participant, before: city, after },
      });
      if (code) return { ok: false, code, event: event(city) };
      const teamId = team?.id ?? null;
      return {
        ok: true,
        event: event(to),
        write: update({ team_id: teamId }),
        announce: (live) =>
          live.movePlayer(gameId, participant, { teamId, cityId: to }),
      };
    }
    case "renamePlayer": {
      const event: CatalogEvent = {
        type: "teacher.player_renamed",
        payload: { participant }, // EVT-026: no names
      };
      if (problem) return { ok: false, code: problem, event };
      const name = cleanName(intent.payload.name);
      if (name === null) return { ok: false, code: "INVALID_NAME", event };
      if (await nameTaken(db, gameId, participant, name)) {
        return { ok: false, code: "NAME_TAKEN", event };
      }
      return { ok: true, event, write: update({ username: name }) };
    }
    case "kickPlayer": {
      const event: CatalogEvent = {
        type: "teacher.player_kicked",
        payload: { participant, team: city },
      };
      if (problem) return { ok: false, code: problem, event };
      return {
        ok: true,
        event,
        write: update({ kicked_at: new Date() }),
        announce: (live) =>
          live.disconnectPlayer(
            gameId,
            participant,
            undefined,
            CLOSE_REASON.kicked,
          ),
      };
    }
    case "resetSeat": {
      const event: CatalogEvent = {
        type: "teacher.seat_reset",
        payload: { participant },
      };
      if (problem) return { ok: false, code: problem, event };
      if (!secret) throw new Error("NO_SESSION_SECRET");
      const pin = newPin();
      return {
        ok: true,
        event,
        pin,
        // A token nobody was given: the old one stops working (ARCH-033).
        write: update({
          token_hash: hashToken(newToken()),
          pin_hash: hashPin(secret, participant, pin),
        }),
        announce: (live) =>
          live.disconnectPlayer(
            gameId,
            participant,
            undefined,
            CLOSE_REASON.seatReset,
          ),
      };
    }
  }
}

async function nameTaken(
  db: Db,
  gameId: number,
  participant: string,
  name: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: players.player_id })
    .from(players)
    .where(
      and(
        eq(players.game_id, gameId),
        eq(sql`lower(${players.username})`, sql`lower(${name})`),
        ne(players.participant_id, participant),
      ),
    );
  return rows.length > 0;
}
