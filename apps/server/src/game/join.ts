// Players joining and re-joining by room code (ARCH-030 – ARCH-035).

import { randomUUID } from "node:crypto";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import {
  JoinGameSchema,
  normalizeRoomCode,
  type JoinGameRequest,
  type JoinGameResponse,
} from "@cs/shared";
import { games as gameRows, players, teams } from "../db/drizzle-schema.ts";
import { hashPin, hashToken, newPin, newToken } from "../db/tokens.ts";
import { HttpError } from "../http-error.ts";
import { RateLimit, clientKey } from "../rate-limit.ts";
import { errorKind, type Db } from "../realtime/index.ts";
import type { ActiveGames } from "./active-games.ts";
import type { LiveRoom } from "./moderation.ts";
import { cleanName, isProfane } from "./player-names.ts";

export type JoinOptions = {
  getDb: () => Promise<Db> | Db;
  games: ActiveGames;
  // SESSION_SECRET, which keys the PIN hashes.
  secret: string;
  live: () => LiveRoom;
};

const MINUTE = 60_000;

// Returns the handler of one join request. Its limits live in memory.
export function joiner({ getDb, games, secret, live }: JoinOptions) {
  // A school is often one IP address, so this allows a few classes at once.
  const joins = new RateLimit(120, MINUTE);
  // A 4-digit PIN: five guesses a minute take over a day to try them all.
  const wrongPins = new RateLimit(5, MINUTE);
  const wrongPinsByIp = new RateLimit(30, MINUTE);

  return async (
    rawCode: string,
    body: unknown,
    ip: string,
  ): Promise<JoinGameResponse> => {
    const client = clientKey(ip);
    if (!joins.take(client)) throw tooMany();
    const { name, pin } = parseJoin(body);
    const code = normalizeRoomCode(rawCode);
    const db = await getDb();
    const [found] = code
      ? await db
          .select({ id: gameRows.game_id })
          .from(gameRows)
          .where(eq(gameRows.room_code, code))
      : [];
    if (!found) {
      throw new HttpError(
        404,
        "NO_GAME",
        "No game has that code. Check with your teacher.",
      );
    }

    // The game's lock, so a class arriving at once is spread evenly and a
    // kick or a lock cannot fall between the checks and the write.
    return games.runExclusive(found.id, async () => {
      const [game] = await db
        .select()
        .from(gameRows)
        .where(eq(gameRows.game_id, found.id));
      if (!game || game.phase === "ended") {
        throw new HttpError(409, "GAME_ENDED", "This game has ended.");
      }
      const [player] = await db
        .select()
        .from(players)
        .where(
          and(
            eq(players.game_id, game.game_id),
            eq(sql`lower(${players.username})`, sql`lower(${name})`),
          ),
        );
      if (player?.kicked_at) {
        throw new HttpError(
          403,
          "KICKED",
          "Your teacher removed you from this game.",
        );
      }

      if (pin !== undefined) {
        // Per player, not per spelling: the database matches names more
        // loosely than toLowerCase (e.g. "İ"), so a spelling key would give
        // each variant its own guesses.
        const key = `${game.game_id}:${player?.participant_id ?? name.toLowerCase()}`;
        // Counted before the check, so guesses sent at once all count.
        const mayTry = wrongPinsByIp.take(client) && wrongPins.take(key);
        if (!mayTry) throw tooMany();
        const token = player && (await rejoin(db, player, pin));
        if (!token) {
          throw new HttpError(
            403,
            "WRONG_PIN",
            "That name and PIN don't match. Ask your teacher for a new PIN.",
          );
        }
        wrongPins.giveBack(key);
        wrongPinsByIp.giveBack(client);
        // ARCH-035
        live().disconnectPlayer(
          game.game_id,
          player.participant_id,
          hashToken(token),
        );
        return reply(game.room_code, player, token, pin);
      }

      if (player) {
        throw new HttpError(
          409,
          "NAME_TAKEN",
          "Someone in this game has that name. If it's you, enter your PIN. If not, pick another name.",
        );
      }
      if (game.locked) {
        throw new HttpError(
          403,
          "ROOM_LOCKED",
          "Your teacher has locked this game. Ask them to let you in.",
        );
      }
      if (isProfane(name)) {
        throw new HttpError(400, "BAD_NAME", "Please pick another name.");
      }
      const joined = await addPlayer(db, game.game_id, name);
      // The player is saved, so a failed roster update must not cost them
      // their PIN: they could never re-join. Teachers catch up on the next
      // change or reconnect.
      try {
        await live().rosterChanged(game.game_id);
      } catch (error) {
        console.error("roster update failed:", errorKind(error));
      }
      return reply(game.room_code, joined, joined.token, joined.pin);
    });
  };

  // ARCH-033: the PIN check and the new token are one conditional update.
  // Returns the new token, or null when the PIN is wrong.
  async function rejoin(
    db: Db,
    player: typeof players.$inferSelect,
    pin: string,
  ): Promise<string | null> {
    const token = newToken();
    const updated = await db
      .update(players)
      .set({ token_hash: hashToken(token) })
      .where(
        and(
          eq(players.player_id, player.player_id),
          eq(players.pin_hash, hashPin(secret, player.participant_id, pin)),
          isNull(players.kicked_at),
        ),
      )
      .returning({ id: players.player_id });
    return updated.length > 0 ? token : null;
  }

  async function addPlayer(db: Db, gameId: number, username: string) {
    const token = newToken();
    const pin = newPin();
    const participantId = randomUUID(); // ARCH-034
    await db.insert(players).values({
      game_id: gameId,
      team_id: await smallestTeam(db, gameId),
      participant_id: participantId,
      username,
      token_hash: hashToken(token),
      pin_hash: hashPin(secret, participantId, pin),
    });
    return { participant_id: participantId, username, token, pin };
  }
}

// The city with the fewest players, as in LC2. Teams are created in the
// scenario's order, which breaks ties.
async function smallestTeam(db: Db, gameId: number): Promise<number | null> {
  const [team] = await db
    .select({ id: teams.team_id })
    .from(teams)
    .leftJoin(
      players,
      and(eq(players.team_id, teams.team_id), isNull(players.kicked_at)),
    )
    .where(eq(teams.game_id, gameId))
    .groupBy(teams.team_id)
    .orderBy(asc(count(players.player_id)), asc(teams.team_id))
    .limit(1);
  return team?.id ?? null;
}

function parseJoin(body: unknown): {
  name: string;
  pin: JoinGameRequest["pin"];
} {
  const parsed = JoinGameSchema.safeParse(body);
  if (!parsed.success) {
    throw parsed.error.issues.some((issue) => issue.path[0] === "pin")
      ? new HttpError(400, "BAD_PIN", "A PIN is 4 digits.")
      : badName();
  }
  const name = cleanName(parsed.data.username);
  if (name === null) throw badName();
  return { name, pin: parsed.data.pin };
}

const badName = () =>
  new HttpError(400, "BAD_NAME", "Enter a name of 2 to 24 characters.");

const tooMany = () =>
  new HttpError(
    429,
    "TOO_MANY_TRIES",
    "Too many tries. Wait a minute, then try again.",
  );

function reply(
  roomCode: string,
  player: { participant_id: string; username: string },
  token: string,
  pin: string,
): JoinGameResponse {
  return {
    roomCode,
    participantId: player.participant_id,
    username: player.username,
    token,
    pin,
  };
}
