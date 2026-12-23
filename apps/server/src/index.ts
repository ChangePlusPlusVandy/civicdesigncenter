import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";
import { teacherAuth } from "./auth/teacher-auth.ts";
import { isLoopbackOrigin, parseCorsOrigins } from "./cors.ts";
import { Sandbox } from "./sandbox/index.ts";
import { openStore } from "./sandbox/store.ts";
import {
  anyOf,
  errorKind,
  playerTokenAuth,
  Realtime,
  rosterLoader,
} from "./realtime/index.ts";
import { ActiveGames } from "./game/active-games.ts";
import { teacherCookieAuth } from "./game/access.ts";
import { demoRouter } from "./game/demo.ts";
import { gameRouter } from "./game/http.ts";
import { actionPipeline } from "./game/pipeline.ts";
import { projectorKeyAuth } from "./game/projector.ts";

// Load the repo-root .env if present (local dev). Deployed environments set real env vars.
try {
  process.loadEnvFile(fileURLToPath(new URL("../../../.env", import.meta.url)));
} catch {
  // No .env file: rely on the environment.
}

const port = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

// From apps/server/{src,dist}/index.* to apps/web/dist.
const webDist =
  process.env.WEB_DIST ??
  fileURLToPath(new URL("../../web/dist", import.meta.url));

// Games are saved to Postgres when DATABASE_URL is set (Neon in staging),
// otherwise to a local PGlite folder, and come back after a restart. The
// container's default folder isn't writable, so production needs a database
// or a folder chosen on purpose (the e2e tests use one).
if (
  isProduction &&
  !process.env.DATABASE_URL &&
  !process.env.SANDBOX_PGLITE_DIR
) {
  console.error(
    "Set DATABASE_URL (or SANDBOX_PGLITE_DIR to a writable folder) when NODE_ENV=production.",
  );
  process.exit(1);
}
const sandbox = await Sandbox.open({
  store: await openStore(
    process.env.DATABASE_URL || undefined,
    process.env.SANDBOX_PGLITE_DIR || undefined,
  ),
});
// Opened on first use. Boot opens it to rehydrate games (ARCH-053) except in
// production without DATABASE_URL.
const getDb = () => import("./db/index.ts").then((m) => m.db);

// SESSION_SECRET signs teacher sessions, PIN hashes and projector keys
// (ARCH-036). The example value is the development default and is refused in
// production.
const DEV_SESSION_SECRET = "dev-only-change-me"; // .env.example
const givenSecret = process.env.SESSION_SECRET || undefined;
const secret = isProduction
  ? givenSecret === DEV_SESSION_SECRET
    ? undefined
    : givenSecret
  : (givenSecret ?? DEV_SESSION_SECRET);
if (!secret) {
  console.error(
    "SESSION_SECRET is missing or the example value: teacher sign-in, joining and projectors are off.",
  );
}

// ARCH-062: one allow-list for HTTP and Socket.IO.
const isListed = parseCorsOrigins(process.env.CORS_ORIGINS);
const isAllowedOrigin = isProduction
  ? isListed
  : (origin: string) => isListed(origin) || isLoopbackOrigin(origin);

// The main game's active games live in memory (ARCH-053).
const activeGames = new ActiveGames(getDb);
const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
const teachers =
  secret === undefined
    ? undefined
    : teacherAuth({
        getDb,
        secret,
        isProduction,
        isAllowedOrigin,
        inviteCode: process.env.TEACHER_INVITE_CODE || undefined,
        publicUrl: process.env.PUBLIC_URL || undefined,
        google:
          GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
            ? {
                clientId: GOOGLE_CLIENT_ID,
                clientSecret: GOOGLE_CLIENT_SECRET,
              }
            : undefined,
      });

// TEMPORARY: DEMO_SECRET enables demo game creation (ARCH-063).
const demoSecret = process.env.DEMO_SECRET || undefined;
const demo =
  demoSecret && secret
    ? demoRouter({ getDb, demoSecret, projectorSecret: secret })
    : undefined;

const app = createApp({
  webDist: isProduction ? webDist : undefined,
  sandbox,
  main:
    secret && teachers
      ? {
          auth: teachers.handler,
          api: gameRouter({
            getDb,
            games: activeGames,
            secret,
            live: () => realtime,
            teacherOf: teachers.teacherOf,
            isAllowedOrigin,
          }),
        }
      : undefined,
  demo,
  isAllowedOrigin,
});
const server = createServer(app);

// ARCH-053: active games are rehydrated from their snapshots on boot. A
// production server with no DATABASE_URL has no writable game database, so
// it skips this and loads games on first use.
if (!isProduction || process.env.DATABASE_URL) {
  try {
    const count = await activeGames.rehydrate();
    console.log(`rehydrated ${count} active game(s)`);
  } catch (error) {
    // Not fatal: each game loads from its snapshot on first use instead.
    console.error("game rehydration failed:", errorKind(error));
  }
}

// One Socket.IO server: the sandbox on /sandbox, the main game on / (ARCH-020).
const io = sandbox.attach(server, isAllowedOrigin);
export const realtime: Realtime = new Realtime(io, {
  authenticate: anyOf(
    playerTokenAuth(getDb),
    projectorKeyAuth(getDb, secret),
    ...(teachers
      ? [
          teacherCookieAuth({
            getDb,
            teacherOf: teachers.teacherOf,
            isAllowedOrigin,
          }),
        ]
      : []),
  ),
  loadSnapshot: activeGames.snapshotLoader(),
  loadRoster: rosterLoader(getDb),
  onAction: actionPipeline({
    getDb,
    games: activeGames,
    secret,
    live: () => realtime,
    broadcast: (gameId, state, version) =>
      realtime.broadcast(gameId, state, version),
  }),
});

server.listen(port, () => {
  console.log(`server listening on http://localhost:${port}`);
});

// Save every game before the process stops (deploys send SIGTERM).
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void sandbox.close().finally(() => process.exit(0));
  });
}
