# Civic Design Center - City Settler project

City Settlers is a browser-based, real-time, multiplayer city-planning
simulation for classrooms. Teams each manage a city on a shared map, acquire
buildings through sealed-bid auctions, gift resources to other teams, and
balance resources against population, pollution and happiness. A projector
shows the whole world; a teacher runs the game from a facilitator console.

The first scenario is set in Nashville, built with Civic Design Center.
Scenarios are data, so teachers can adapt the game to other cities and
classrooms. Scope and requirements: [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md).

## Project layout

This is an npm workspaces monorepo written in TypeScript.

```
apps/web/         React + Vite client
apps/server/      Express + Socket.IO game server (serves the built client in production)
packages/engine/  Pure, deterministic game rules (no I/O)
packages/shared/  Types and schemas shared by web and server
packages/idle/    Rules of the idle-builder prototype at /sandbox
scenarios/        Game data: LC2's original and Nashville
e2e/              Browser tests (Playwright)
deploy/           Droplet setup and deployment
docs/             Specifications
```

## Development

### Requirements

- Node.js 20.19+ or 22.12+
- npm 11 when adding or upgrading dependencies (`npm install -g npm@11`).
  npm 10 can install from the existing lockfile but crashes when resolving
  new packages in this workspace.

### Local development (no Docker)

```sh
npm install
cp .env.example .env   # optional; every value has a local default
npm run dev
```

This starts the web client (Vite, http://localhost:5173) and the server
(http://localhost:3000) together. Open the web client; it forwards `/api`
and `/socket.io` to the server, so there is no CORS setup locally.

Create the tables once, and again after you pull a new migration:

```sh
npm run db:migrate -w apps/server
```

To play: open `/teach`, create an account (any invite code works locally) and a
game, then join at `/join` from other browser profiles.

The database defaults to [PGlite](https://pglite.dev), an embedded Postgres
stored in `apps/server/.pglite/` (gitignored). Leave `DATABASE_URL` blank to use it.
Delete `apps/server/.pglite/` to reset your local data.

### Optional: Docker Postgres

If you want a real Postgres server instead:

```sh
docker compose up -d db
```

Then set `DATABASE_URL=postgres://citysettlers:citysettlers@localhost:5432/citysettlers`
in `.env`. Stop it with `docker compose down` (add `-v` to delete its data).

### Scripts

Run from the repository root:

- `npm run dev` — start the web client and server in watch mode
- `npm run build` — build the web client, then the server
- `npm start` — run the built server (set `NODE_ENV=production` to also serve the client)
- `npm test` — run all tests (Vitest)
- `npm run test:e2e` — browser tests with Playwright, also run in CI (run `npx playwright install chromium` once)
- `npm run test:e2e:devices` — every main-game screen on iPad, Chromebook and phone sizes, and resized live through them during a game (REQ-101), plus the sandbox on every iPad and Chromebook size; slow, so CI runs only the sandbox on one iPad and one Chromebook
- `npm run bots -- --create --players 30` — simulate a class in the sandbox prototype
- `npm run load-test -- --players 30` — play the main game with a full class against a running server and measure it (`--url` and `--invite` for staging)
- `npm run typecheck` — type-check every workspace
- `npm run lint` — lint with oxlint
- `npm run format` / `npm run format:check` — format with Prettier

To run a script in one workspace, use `-w`, for example `npm run dev -w apps/web`.

Database scripts live in the server workspace:

- `npm run db:generate -w apps/server` — generate a migration from `apps/server/src/db/drizzle-schema.ts`
- `npm run db:migrate -w apps/server` — apply migrations (PGlite, or `DATABASE_URL_DIRECT` / `DATABASE_URL` if set)
- `npm run db:seed -w apps/server` — wipe the local database and insert synthetic seed data
- `npm run db:studio -w apps/server` — browse the database in Drizzle Studio

## Docs

The specifications in [`docs/`](docs/README.md) define intended behavior:

- [Requirements](docs/REQUIREMENTS.md): scope, users, screens, non-functional requirements
- [Game rules](docs/GAME-RULES.md): phases, auction, production, stats, gifts
- [Architecture](docs/ARCHITECTURE.md): components, action pipeline, sync, identity, environments
- [Event log](docs/EVENTS.md): research event envelope and catalog
- [Interactions](docs/INTERACTIONS.md): component, sequence, screen-flow and phase diagrams
- [Idle-builder prototype](docs/IDLE-PROTOTYPE.md): design, screens and testing of the idle-builder prototype
- [Spec guidelines](docs/SPEC-GUIDELINES.md): how the specs are written and maintained
- [Contributing](CONTRIBUTING.md): workflow and reviews

Coding agents (Claude Code, Codex, Copilot, Cursor, Gemini) start from
[`AGENTS.md`](AGENTS.md).

## References

[demo slides](https://docs.google.com/presentation/d/1kzFn_MSI3Mv6gJWVl5zjCtrD4eseWc2_JONAXiQr5dg/edit?slide=id.g3849aa00bc5_0_0#slide=id.g3849aa00bc5_0_0)
| [demo video](https://drive.google.com/file/d/1D0ah9Z9wWJuTSE8RJOlgAU1nLr4a_HLn/view)
| [previous github](https://github.com/Visheshk/LC2)
| [previous hosted app](https://citysettlers.visheshk.net/)
| [research paper](https://web.archive.org/web/20260309142333/https://www.pixelplaygrounds.org/citysettlers)
