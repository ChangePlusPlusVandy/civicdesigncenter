# Architecture

| Field         | Value                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------ |
| Status        | Active                                                                                           |
| Applies to    | `apps/web`, `apps/server`, `packages/*`, `deploy/*`                                              |
| Last reviewed | 2026-12-25                                                                                       |
| Related       | [`INTERACTIONS.md`](INTERACTIONS.md), [`EVENTS.md`](EVENTS.md), [`GAME-RULES.md`](GAME-RULES.md) |

## 1. Scope

This document specifies the system's components, the action pipeline,
real-time synchronization, identity, persistence and environments. Game rules
are in [`GAME-RULES.md`](GAME-RULES.md); the event log is in
[`EVENTS.md`](EVENTS.md); diagrams are in [`INTERACTIONS.md`](INTERACTIONS.md).

Deployment model: one or more classroom devices per team, a projector showing
the whole world, and a teacher running the game from a facilitator console.
One server instance hosts all games.

## For people

How the system works, in short. The exact requirements are in the next part.

- A student's device, the projector and the teacher's console are web pages
  connected to one server.
- A device never changes the game itself. It asks the server, and the server
  checks the request, applies it, saves it and sends each screen its new
  view (§4).
- Each screen receives only what its viewer may see. For example, a sealed
  bid goes only to its own team and the teacher (§5).
- Students have no accounts: they join with a room code, a username and a
  PIN. Teachers have accounts and need an invite code (§6).
- The server saves each accepted action, so a restart does not lose the
  game (§7).
- A push to `main` updates the live site after CI passes (§9).

| To find                            | Go to                                                     |
| ---------------------------------- | --------------------------------------------------------- |
| Diagrams of all this               | [`INTERACTIONS.md`](INTERACTIONS.md)                      |
| Which folder holds what            | §3                                                        |
| Where each environment runs        | §9                                                        |
| How to set up or deploy the server | [`deploy/droplet/README.md`](../deploy/droplet/README.md) |
| How to run it on your computer     | [`README.md`](../README.md)                               |

### 2. Technology stack

| Layer   | Choice                                                                              | Status                       |
| ------- | ----------------------------------------------------------------------------------- | ---------------------------- |
| Web     | React 19, Vite, React Router, Tailwind CSS + shadcn/ui, `socket.io-client`          | Implemented                  |
| Server  | Node 22, Express 5, Socket.IO 4, zod, pino                                          | Implemented                  |
| Engine  | TypeScript package with no I/O                                                      | Implemented                  |
| DB      | Postgres via Drizzle ORM: PGlite locally and in CI, Neon in deployed environments   | Implemented                  |
| Auth    | Teachers: Better Auth (email + password, Google). Players: game-scoped bearer token | Implemented; Google untested |
| Tests   | Vitest (unit; server integration on in-memory PGlite), Playwright with axe          | Implemented; both run in CI  |
| Hosting | DigitalOcean droplet (Docker + Cloudflare tunnel), Neon Postgres, Vercel previews   | Implemented                  |

## For agents

The exact requirements. Cite a requirement by its ID.

### 3. Repository layout

| Path               | Contents                                                                                                  | Status                 |
| ------------------ | --------------------------------------------------------------------------------------------------------- | ---------------------- |
| `apps/web/`        | React client                                                                                              | Implemented            |
| `apps/server/`     | Express + Socket.IO server; serves `apps/web/dist` in production                                          | Implemented            |
| `packages/engine/` | `reduce(scenario, state, action)`, `replay(scenario, seed, events)`, `project(scenario, state, audience)` | Implemented            |
| `packages/shared/` | zod schemas and types: actions, socket events, projections, scenario, `can()`                             | Implemented            |
| `packages/idle/`   | Rules of the idle-builder sandbox (§11)                                                                   | Implemented; prototype |
| `scenarios/`       | Scenario JSON: `lc2-default.json` (LC2's game), `nashville-v1.json` (MVP)                                 | Implemented            |
| `e2e/`             | Playwright tests against the production build                                                             | Implemented            |
| `deploy/`          | Droplet runbook and configuration; retired Azure guide                                                    | Implemented            |
| `docs/`            | Specifications                                                                                            | Implemented            |

- ARCH-001: Internal packages export TypeScript source. Vite compiles them for
  the web client; tsup bundles them into the server build.
- ARCH-002: `packages/engine` MUST NOT import from `apps/*` or perform I/O.
  `packages/shared` MUST NOT import Node-only modules.

### 4. Action pipeline

The server is authoritative. Clients send intents; only the server
changes state. Status: Implemented (`apps/server/src/game/pipeline.ts`,
`apps/server/src/game/active-games.ts`).

```
client  emit("action", { clientActionId, type, payload }, ack)
server  auth middleware        -> session { gameId, teamId?, role } + actor { kind: player | teacher, participantId | teacherId }
        per-game mutex         -> one action at a time per game
        zod validation         -> invalid? ack({ ok: false, code: "INVALID" })
        de-duplication         -> seen clientActionId? ack(original result)
        can(role, type)        -> no? ack({ ok: false, code: "FORBIDDEN" })
        team -> city           -> actor.cityId from teams.city_key
        engine.reduce(...)     -> { ok: false, error }? ack({ ok: false, code: error.code })
        DB transaction         -> map city ids to team rows; insert events; update snapshot WHERE version = v; version = v + 1
        broadcast              -> each audience receives its full projection + version
        ack({ ok: true, version })
```

- ARCH-010: Every state change MUST go through this pipeline. No other code
  path writes game state.
- ARCH-011: The server MUST process at most one action per game at a time.
- ARCH-012: `clientActionId` MUST be de-duplicated per participant; a retried
  action returns the original result and changes nothing, also when its
  payload differs.
- ARCH-039: A client MUST keep the `clientActionId` of an action whose ack
  did not arrive (`TIMEOUT`) and reuse it when it sends that action again:
  once, in order, after a reconnect, for the actions a disconnect cut off,
  and when the student retries the same action. Any answer, or 30 s, ends the
  hold; the next try is then a new action. `resetSeat` is never held, because
  only its first ack has the PIN. Status: Implemented.
- ARCH-013: The snapshot update MUST be conditional on the expected
  `version`. A version conflict aborts the transaction. The server then
  reloads the snapshot and runs the action once more on it; a second
  conflict acks `INTERNAL`. The transaction that logs a rejected action
  checks the version the same way.
- ARCH-014: An action that `can()` or the engine rejects (`FORBIDDEN` or a
  `RuleError`) MUST write exactly one event with `outcome: rejected` and its
  `error_code`, in its own transaction. State and version do not change. The
  engine returns only the error; the server builds the event. `INVALID`
  messages and the ARCH-019 refusals are acked and not logged: they are not
  decisions a student made.
- ARCH-015: The `can(role, actionType)` table lives in `packages/shared` and
  runs before the engine. Every player role is allowed every player action,
  including gifts. A `players.role` value that is not in the table is
  allowed no action.
- ARCH-017: The server MUST translate the team's row id to its scenario city
  id (`teams.city_key`) before calling the engine, and translate city ids
  back to `team_id` when writing events (EVT-011).
- ARCH-016: Acks carry `{ ok: true, version }` or `{ ok: false, code }`. Error
  codes are stable strings.
- ARCH-018: `clientActionId` is a string of 1–64 characters. A message
  without one, or with keys beyond `clientActionId`, `type` and `payload`,
  is `INVALID`.
- ARCH-019: An action from a projector session, or from a player without a
  team, is refused with `FORBIDDEN`. The server broadcasts only after the
  transaction commits; an unexpected server error acks `INTERNAL` and logs
  only the error's code or name.

### 5. Real-time synchronization

Status: Implemented. The gateway is `apps/server/src/realtime/`; the
socket contract (`Audience`, event names, connect error codes) is
`packages/shared/src/socket.ts`.

- ARCH-020: Socket.IO rooms exist per game, per team, per player, and one each
  for the projector and the teacher.
- ARCH-021: After every accepted action, and on every (re)connect, each
  audience receives the complete state it is allowed to see plus `version`.
  The server never sends diffs.
- ARCH-022: Clients MUST discard any projection whose `version` is lower than
  the one they hold.
- ARCH-023: `project(scenario, state, audience)` is the only producer of client-bound
  state.

| Audience    | Receives                                                                                                                                                      | Room                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `team`      | Own resources, stats, plot, storage, buildings, own sealed bids, visible map window, public auction state, own gift history, a forecast of the round          | per team; per player without a team |
| `projector` | Whole map, every city's public stats and wealth, round, phase, ready count, lots and their results, who gave to whom; no open bids, resources or gift amounts | per game                            |
| `teacher`   | Full state, including all sealed bids                                                                                                                         | per game                            |

- ARCH-024: Sealed bids MUST appear only in the owning team's and the
  teacher's projections until the lot resolves.
- ARCH-025: The main game uses the default namespace `/`. On every connection
  the server sends `scenario`, the game's scenario (RULE-121), and then
  `state` with `{ version, state, room }`, where `state` is the projection and
  `room` is ARCH-037. The client sends `action` (§4).
- ARCH-026: The server MUST authenticate a socket before it joins any room.
  A refused connection receives a `connect_error` whose message is
  `UNAUTHORIZED` (missing, unknown, replaced or kicked credentials) or
  `INTERNAL`.
- ARCH-027: Every player role receives the `team` audience through its team
  room. A player without a team receives the `team` projection with
  `cityId: null` and `city: null` through its player room. The city
  view and the trade view (REQ-004) show the same projection.
- ARCH-028: Only the teacher projection contains `seed` and `rng`. Every
  other projection is built from an allow-list of fields, so new state
  reaches an audience only when its projection names it.
- ARCH-029: The `team` projection carries the stocks of the features inside
  the team's view (RULE-032); the projector and the teacher receive every
  feature's stocks.

| Room                         | Members                         |
| ---------------------------- | ------------------------------- |
| `game:<gameId>`              | Every socket of the game        |
| `game:<gameId>:team:<id>`    | Players of team `teams.team_id` |
| `game:<gameId>:player:<pid>` | Sockets of one `participantId`  |
| `game:<gameId>:projector`    | Projector sockets               |
| `game:<gameId>:teacher`      | Teacher sockets                 |

### 6. Identity and access

#### 6.1 Players

- ARCH-030: `POST /api/games/:code/join` with `{ username }` creates a
  player (username unique per game, profanity-filtered) and returns a
  game-scoped token and a PIN. The server generates the PIN at random and
  rejects candidates that fail a filter (offensive or trivially guessable
  values). With `{ username, pin }` it re-joins (ARCH-033). The server stores
  only hashes of the token and the PIN; the PIN hash is an HMAC keyed with
  `SESSION_SECRET`. A new player is put on the smallest team (RULE-021).
  Joining is refused after the game ends, for a kicked player, and for a new
  player while the room is locked. The server limits joins per IP address,
  and wrong PINs per player (per name when no player has it) and per IP
  address. An IPv6 /64 counts as one address. Status: Implemented.
- ARCH-031: The token is an opaque random value; it carries no data. The
  server hashes it and reads the session's `gameId`, `participantId`, `teamId`
  and `role` from the `players` row. `role` defaults to `seat`.
- ARCH-032: The client keeps the token in `localStorage` and sends it in the
  Socket.IO `auth` payload. No player HTTP route takes the token.
- ARCH-033: Re-join: the same username and PIN issue a new token for the same
  `participantId`. The server overwrites `players.token_hash` with the new
  token's hash, so the previous token no longer authenticates. The PIN check
  and the overwrite MUST run as one conditional update in a single
  transaction.
- ARCH-034: There are no student accounts. `participantId` is a
  random UUID and is the only player identifier in logs.
- ARCH-035: On re-join the server MUST disconnect every socket opened with
  the previous token.

- ARCH-036: A projector authenticates with `auth: { roomCode, projectorKey }`.
  The key is the base64url HMAC-SHA256 of `projector:<gameId>:<roomCode>`
  under `SESSION_SECRET`; only the game's teacher can read it. The session
  receives only the `projector` audience and cannot act (ARCH-019). With
  `NODE_ENV=production` and no `SESSION_SECRET`, or its `.env.example` value,
  the server refuses every projector, sign-in and join. Status: Implemented.
- ARCH-037: `room` holds the room code, the lock, the number of players per
  city and a player list with `participantId`, username, city and whether the
  player is connected. The teacher receives every player, a team receives its
  own players, and the projector receives an empty list. A change of players
  or connections resends the current state with the same `version`.
- ARCH-038: Before the server closes a player's sockets, it sends each one
  `closed` with `{ reason }`: `KICKED` for a kick, `SEAT_RESET` for a seat
  reset and `REPLACED` for a re-join (ARCH-035). The client shows the
  matching message; a close without a reason reads as `REPLACED`. Status:
  Implemented.

#### 6.2 Teachers

- ARCH-040: Teachers sign up with an invite code and sign in with email +
  password or Google, via Better Auth. Google sign-in is enabled only on the
  staging origin; previews use email + password. Sign-up needs
  `TEACHER_INVITE_CODE`; without it, production accepts no new account. Sign-in and
  sign-up are each limited to 30 requests a minute per IP address (ARCH-066)
  in every environment.
  Status: Implemented; the Google flow is untested against Google.
- ARCH-041: Every teacher action MUST check `game_roles` for the target game.
  A game that is not the teacher's answers `404`.
- ARCH-042: Teacher moderation: assign teams, kick, rename, reset a seat,
  lock the room.
- ARCH-043: Moderation intents (`assignTeam`, `renamePlayer`, `kickPlayer`,
  `resetSeat`, `lockRoom`) go through the action pipeline. The server changes
  rows, logs the `teacher.*` event and raises the snapshot version in one
  transaction; the engine state does not change. They work in every phase
  except `ended`. `resetSeat` returns the new PIN only in the teacher's ack.
- ARCH-044: Requests that act on the session cookie MUST come from an origin in
  the CORS allow-list (ARCH-062) and MUST be JSON. Teacher sockets check the
  origin too.

### 7. Persistence

- ARCH-050: Tables: `games`, `teams`, `players` (with `role`, text, default
  `seat`), `game_roles`, `snapshots` (state JSON + `version`), `events`
  (append-only), plus the Better Auth tables. A team that has events cannot
  be deleted on its own; deleting its game removes both (EVT-001). The schema is
  `apps/server/src/db/drizzle-schema.ts`; migrations are in
  `apps/server/drizzle/`. Status: Implemented.
- ARCH-051: The database driver is chosen by `DATABASE_URL`: blank selects
  PGlite in `apps/server/.pglite/`; otherwise `pg`. The PGlite folder and
  the repo-root `.env` MUST resolve to the same files whether the server
  runs from source or from the built bundle (`dist/`), and whatever folder it
  starts in. Outside a repo checkout (a deployed image) no `.env` is read and
  PGlite uses the working directory.
- ARCH-052: The server keeps the latest snapshot per game for rehydration
  (one `snapshots` row per game) and one snapshot per round for research and
  replay (the `round.snapshot` event, EVT-007).
- ARCH-053: On boot the server rehydrates every game whose phase is not
  `ended` from its latest snapshot and keeps it in memory; a game created
  after boot is loaded on first use. The action that ends a game unloads it
  and its lock once it commits; reads of an ended game (exports, the teacher
  console, the projector, a reconnect) load it from the database and do not
  keep it. `replay(scenario, seed, events)` (RULE-004) rebuilds the same
  state from the event log; the tests use it and the server does not. In
  production without `DATABASE_URL` (a sandbox-only server) boot skips this
  step. Status: Implemented.
- ARCH-054: The event log schema and catalog are specified in
  [`EVENTS.md`](EVENTS.md).
- ARCH-055: `games.phase` and `games.paused` hold the latest snapshot's
  `phase` and `paused` (GAME-RULES §3). The server MUST update them in the
  same transaction as the snapshot.
- ARCH-056: Migrations and `drizzle-kit` manage only the tables in ARCH-050.
  `drizzle.config.ts` excludes `sandbox_*`, so `drizzle-kit` never alters or
  drops the sandbox tables (ARCH-091).

### 8. HTTP surface

| Method    | Path                              | Purpose                                            | Status      |
| --------- | --------------------------------- | -------------------------------------------------- | ----------- |
| GET       | `/healthz`, `/api/healthz`        | `{ ok: true, engineVersion }`                      | Implemented |
| POST      | `/api/games/:code/join`           | Player join and re-join                            | Implemented |
| GET       | `/api/me`                         | The signed-in teacher                              | Implemented |
| GET       | `/api/scenarios`                  | Built-in scenarios                                 | Implemented |
| GET, POST | `/api/games`                      | The teacher's games; create a game from a scenario | Implemented |
| GET       | `/api/games/:gameId`              | One game, with its scenario and projector key      | Implemented |
| GET       | `/api/games/:gameId/events`       | Event log, 200 rows a page                         | Implemented |
| GET       | `/api/games/:gameId/export/:file` | `events.csv` and `snapshots.csv`                   | Implemented |
| *         | `/api/auth/*`                     | Better Auth                                        | Implemented |
| GET       | any other non-API path            | SPA `index.html` fallback (production)             | Implemented |

- ARCH-060: Unknown `/api/*` paths return `404 { error: "not_found" }`.
- ARCH-061: In production the server serves `apps/web/dist` and leaves `/api`
  and `/socket.io` to their handlers. Files under `/assets/` have content
  hashes in their names and MUST be sent with
  `Cache-Control: public, max-age=31536000, immutable`; `index.html` MUST NOT
  be marked immutable, so a deploy reaches browsers on the next load.
- ARCH-062: CORS, for HTTP and Socket.IO, allows only the server's own
  origin and the origins in `CORS_ORIGINS`. An entry may hold one `*` between
  two fixed parts of a host label, to match this project's Vercel previews.
  The server MUST refuse to start on a pattern that matches a whole hosting
  domain, such as `https://*.vercel.app`.
- ARCH-063: Withdrawn (#91).
- ARCH-064: Bodies are JSON types in `packages/shared/src/api.ts`. An error is
  `{ error, message }`, plus `issues` for `INVALID_SCENARIO`.
- ARCH-065: Every HTTP response carries the headers below. Status:
  Implemented (`apps/server/src/security-headers.ts`).

| Header                      | Value                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| `Content-Security-Policy`   | Scripts, connections and frames from the server's own origin only; no plugins; no `<base>` |
| `X-Content-Type-Options`    | `nosniff`                                                                                  |
| `X-Frame-Options`           | `SAMEORIGIN`                                                                               |
| `Referrer-Policy`           | `same-origin`                                                                              |
| `Strict-Transport-Security` | `max-age=15552000`, with `NODE_ENV=production` and only on requests that arrived by HTTPS  |

- ARCH-066: The client IP address used by the limits of ARCH-030 and ARCH-040
  is the last address in `X-Forwarded-For` that is not a loopback,
  link-local or private address. The header counts only on a connection from
  such an address. Behind the deployment's proxy (deploy/droplet) a client
  therefore cannot choose the address it is counted under. A client that
  connects directly from a private network, as on a local demo on a school
  network (ARCH-073), can set the header and choose its address. Status:
  Implemented.

### 9. Environments

| Env        | Web                                         | API        | DB                                         |
| ---------- | ------------------------------------------- | ---------- | ------------------------------------------ |
| Local      | Vite :5173, proxies `/api` and `/socket.io` | :3000      | PGlite in `./.pglite/`, or optional Docker |
| CI         | —                                           | tests only | In-memory PGlite                           |
| PR preview | Vercel (`VITE_API_URL` = staging)           | Droplet    | Neon                                       |
| Staging    | Served by the server (same origin)          | Droplet    | Neon                                       |
| Production | Served by the server (same origin)          | Droplet    | Neon                                       |

- ARCH-070: Local development and CI MUST NOT connect to Neon.
- ARCH-071: On push to `main`, GitHub Actions builds the server image to
  GHCR (`image.yml`) and then redeploys the droplet through the `droplet`
  environment (`deploy-droplet.yml`). Status: Implemented. See
  [`deploy/droplet/README.md`](../deploy/droplet/README.md).
- ARCH-075: On push to `main`, after CI passes, GitHub Actions MUST run
  migrations against Neon using `DATABASE_URL_DIRECT` before the deploy. The
  `migrate` job of `deploy-droplet.yml` does this in the `neon` environment
  (`main` only); the deploy job needs it to succeed. Status: Implemented.
- ARCH-072: The droplet is a shared host: changes there are additive only.
- ARCH-073: No fallback host is running. `deploy/azure-appservice/README.md`
  recreates Azure App Service if needed. For a local demo:
  `npm run build && NODE_ENV=production npm start` with `DATABASE_URL` set to
  Neon.
- ARCH-074: Configuration variables are listed in `.env.example`. Real values
  live in GitHub Actions, Vercel and the server environment, never in the
  repository.

### 10. Security requirements

Derived from LC2's known defects (no server-side checks, all data published to
all clients, hard-coded credentials).

- ARCH-080: The server MUST authenticate every socket connection and HTTP
  request that touches a game.
- ARCH-081: The server MUST validate every action payload with zod before it
  reaches the engine.
- ARCH-082: The server MUST NOT send password hashes, token hashes, other
  teams' private data or sealed bids outside ARCH-024.
- ARCH-083: Credentials and secrets MUST come from the environment.
- ARCH-084: Phases and turn order MUST be enforced by the engine on the
  server, never only in the UI.

### 11. Idle-builder sandbox

Status: Implemented. The sandbox is a separate prototype game
(`packages/idle`, `apps/server/src/sandbox`) that runs beside the main game
without sharing its engine, tables or routes. The design is in
[`IDLE-PROTOTYPE.md`](IDLE-PROTOTYPE.md); its events are in
[`EVENTS.md`](EVENTS.md) §7.

| Part      | Value                                                                                    |
| --------- | ---------------------------------------------------------------------------------------- |
| REST      | `/api/sandbox/games`, `/api/sandbox/games/:code`, `…/join`, `…/log`, `…/export/:kind`    |
| Socket.IO | Namespace `/sandbox`; client events `action`, `admin`; server events `state`, `events`   |
| Tables    | `sandbox_games` (one snapshot per game), `sandbox_events` (the log)                      |
| Config    | `DATABASE_URL`, or a PGlite folder in `SANDBOX_PGLITE_DIR` (default `./.pglite-sandbox`) |

- ARCH-090: The sandbox follows the action pipeline rules ARCH-010, ARCH-012,
  ARCH-021, ARCH-022 and ARCH-081 within its own namespace and tables.
- ARCH-091: The sandbox MUST NOT read or write the main game's tables, and
  its tables carry the `sandbox_` prefix.
- ARCH-092: The server MUST reject any sandbox socket message larger than
  16 KB.
- ARCH-093: An error while handling one sandbox message MUST fail only that
  message, with code `INTERNAL`, and MUST NOT stop the process.
- ARCH-094: The server MUST remember each participant's recent
  `clientActionId`s in the saved game, so a retry after a restart is not
  applied twice.
- ARCH-095: A failed save MUST keep its unsaved log rows for the next save.
  Rows are written at most 1,000 per statement.
- ARCH-096: With `NODE_ENV=production`, the server MUST exit at startup with
  a message when neither `DATABASE_URL` nor `SANDBOX_PGLITE_DIR` is set.
- ARCH-097: The server MUST refuse with HTTP 429 and `TOO_MANY_TRIES` more
  than 10 game creations or more than 120 join requests per IP address per
  minute. An IPv6 /64 counts as one address.
- ARCH-098: The server MUST refuse a new game with HTTP 503 and
  `SERVER_FULL` while it holds 200 games, ended games included, after
  removing games idle for 12 hours. A game with a connected client is not
  idle. The server MUST save a game's unsaved changes before removing it.
  It MUST refuse a new game with HTTP 429 and `TOO_MANY_TRIES` while the
  requesting IP address created 20 of the games it holds. Games restored
  after a restart count against no address.
- ARCH-099: The server MUST refuse a join with HTTP 409 and `GAME_FULL` once
  a game has 60 players.
