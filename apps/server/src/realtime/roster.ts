// Who is in a game's room, and what each audience may know about it
// (packages/shared/src/api.ts, RoomInfo).

import { and, asc, eq, isNull } from "drizzle-orm";
import type { RoomInfo } from "@cs/shared";
import { games, players, teams } from "../db/drizzle-schema.ts";
import type { Db, SocketSession } from "./auth.ts";

export type Roster = {
  roomCode: string;
  locked: boolean;
  cities: string[];
  // Kicked players are not in it.
  players: { participantId: string; username: string; city: string | null }[];
};

export type RosterLoader = (gameId: number) => Promise<Roster | null>;

export function rosterLoader(getDb: () => Promise<Db> | Db): RosterLoader {
  return async (gameId) => {
    const db = await getDb();
    const [game] = await db
      .select({ roomCode: games.room_code, locked: games.locked })
      .from(games)
      .where(eq(games.game_id, gameId));
    if (!game) return null;
    const cities = await db
      .select({ city: teams.city_key })
      .from(teams)
      .where(eq(teams.game_id, gameId))
      .orderBy(asc(teams.team_id));
    const members = await db
      .select({
        participantId: players.participant_id,
        username: players.username,
        city: teams.city_key,
      })
      .from(players)
      .leftJoin(teams, eq(teams.team_id, players.team_id))
      .where(and(eq(players.game_id, gameId), isNull(players.kicked_at)))
      .orderBy(asc(players.player_id));
    return { ...game, cities: cities.map((t) => t.city), players: members };
  };
}

// The teacher sees every player, a team its own players, and the projector
// counts only.
export function roomInfo(
  roster: Roster,
  session: SocketSession,
  isConnected: (participantId: string) => boolean,
): RoomInfo {
  const counts: Record<string, number> = Object.fromEntries(
    roster.cities.map((city) => [city, 0]),
  );
  for (const { city } of roster.players) {
    counts[city ?? ""] = (counts[city ?? ""] ?? 0) + 1;
  }
  const visible = roster.players.filter((p) => {
    switch (session.kind) {
      case "teacher":
        return true;
      case "projector":
        return false;
      case "player":
        // Players without a team are not a team: each sees only themselves.
        return session.cityId === null
          ? p.participantId === session.participantId
          : p.city === session.cityId;
    }
  });
  return {
    roomCode: roster.roomCode,
    locked: roster.locked,
    counts,
    players: visible.map((p) => ({
      ...p,
      connected: isConnected(p.participantId),
    })),
  };
}
