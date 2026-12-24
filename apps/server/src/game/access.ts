import type { IncomingHttpHeaders } from "node:http";
import { and, eq } from "drizzle-orm";
import type { MeResponse } from "@cs/shared";
import { isTrustedRequest, type OriginCheck } from "../cors.ts";
import { game_roles } from "../db/drizzle-schema.ts";
import type { Authenticator, Db } from "../realtime/index.ts";

const MAX_ID = 2 ** 31 - 1; // games.game_id is an integer column

export function isGameId(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) > 0 && Number(value) < MAX_ID;
}

// ARCH-041: only a game's owner acts as its teacher.
export async function ownsGame(
  db: Pick<Db, "select">,
  gameId: number,
  teacherId: string,
): Promise<boolean> {
  const rows = await db
    .select({ role: game_roles.role })
    .from(game_roles)
    .where(
      and(
        eq(game_roles.game_id, gameId),
        eq(game_roles.user_id, teacherId),
        eq(game_roles.role, "owner"),
      ),
    );
  return rows.length > 0;
}

// Teacher sockets: `auth: { teacherGameId }` and the session cookie of the
// handshake. WebSockets are not covered by CORS, so the origin is checked
// here.
export function teacherCookieAuth(options: {
  getDb: () => Promise<Db> | Db;
  teacherOf: (headers: IncomingHttpHeaders) => Promise<MeResponse | null>;
  isAllowedOrigin: OriginCheck;
}): Authenticator {
  return async ({ auth, headers }) => {
    const gameId = auth.teacherGameId;
    if (!isGameId(gameId)) return null;
    if (!isTrustedRequest(options.isAllowedOrigin, headers)) return null;
    const teacher = await options.teacherOf(headers);
    if (!teacher) return null;
    if (!(await ownsGame(await options.getDb(), gameId, teacher.id))) {
      return null;
    }
    return { kind: "teacher", gameId, teacherId: teacher.id };
  };
}
