// Test helpers: fresh in-memory database, row factories, and a DB error assertion
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, inject } from "vitest";
import * as schema from "./drizzle-schema";
import { games, teams, players, events } from "./drizzle-schema";
import { migrationsFolder } from "./test-template";
import { hashToken } from "./tokens";

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;

// New in-memory PGlite with all migrations applied (run npm run db:generate
// first). Copies the folder test-template.ts saved for this run, which skips
// a cold start and the migrations; without it, boots and migrates.
export async function createTestPglite() {
  const template = inject("pgliteTemplate");
  if (template) {
    const loadDataDir = new Blob([readFileSync(template)]);
    return PGlite.create({ loadDataDir });
  }
  const lite = new PGlite();
  await migrate(drizzle({ client: lite }), { migrationsFolder });
  return lite;
}

export async function createTestDb() {
  return drizzle({ client: await createTestPglite(), schema });
}

// Keeps room codes / usernames / cities unique between calls
let counter = 0;
const next = () => ++counter;

// .returning() is typed as an array, so fail loudly here instead of handing undefined to the test
function single<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) throw new Error("insert returned no row");
  return row;
}

//FACTORIES: sensible defaults, pass overrides for the column under test
export async function makeGame(
  db: TestDb,
  overrides: Partial<typeof games.$inferInsert> = {},
) {
  return single(
    await db
      .insert(games)
      .values({
        scenario_id: "lc2-default",
        room_code: `R${next()}`,
        rng_seed: 1,
        ...overrides,
      })
      .returning(),
  );
}

export async function makeTeam(
  db: TestDb,
  game_id: number,
  overrides: Partial<typeof teams.$inferInsert> = {},
) {
  return single(
    await db
      .insert(teams)
      .values({
        game_id,
        name: `Team ${next()}`,
        city_key: `city-${next()}`,
        ...overrides,
      })
      .returning(),
  );
}

export async function makePlayer(
  db: TestDb,
  game_id: number,
  overrides: Partial<typeof players.$inferInsert> = {},
) {
  const n = next();
  return single(
    await db
      .insert(players)
      .values({
        game_id,
        username: `player${n}`,
        token_hash: hashToken(`token-${n}`),
        ...overrides,
      })
      .returning(),
  );
}

// Defaults to a system event (no participant, no team) with a fresh seq
export async function makeEvent(
  db: TestDb,
  game_id: number,
  overrides: Partial<typeof events.$inferInsert> = {},
) {
  return single(
    await db
      .insert(events)
      .values({
        game_id,
        seq: next(),
        actor_type: "system",
        outcome: "applied",
        version: 1,
        round: 1,
        phase: "lobby",
        type: "x",
        payload: {},
        ...overrides,
      })
      .returning(),
  );
}

//POSTGRES ERROR CODES used by the constraint tests
export const PG = {
  UNIQUE: "23505",
  FOREIGN_KEY: "23503",
  NOT_NULL: "23502",
  INVALID_ENUM: "22P02",
  TOO_LONG: "22001",
  CHECK: "23514",
} as const;

// Drizzle wraps driver errors in DrizzleQueryError, the Postgres error is on .cause
export async function expectDbError(
  query: Promise<unknown>,
  code: string,
  constraint?: string,
) {
  const err: any = await query.then(
    () => {
      throw new Error("expected the query to fail");
    },
    (e: unknown) => e,
  );
  const pgErr = err?.cause ?? err;
  expect(pgErr.code).toBe(code);
  if (constraint) expect(pgErr.constraint).toBe(constraint);
}
