// Vitest global setup: boots PGlite and applies the migrations once per run,
// then saves the data folder for createTestDb() to copy. A cold PGlite start
// (initdb) plus the migrations is the slowest part of every server test file,
// and with each file doing it at the same time on a busy machine it used to
// pass the hook time limit. Loading a saved folder skips both.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    // Path of the migrated PGlite data folder, saved as an uncompressed tar.
    pgliteTemplate: string;
  }
}

export const migrationsFolder = fileURLToPath(
  new URL("../../drizzle", import.meta.url),
);

export default async function setup(project: TestProject) {
  const lite = new PGlite();
  await migrate(drizzle({ client: lite }), { migrationsFolder });
  const dump = await lite.dumpDataDir("none");
  await lite.close();

  const dir = mkdtempSync(path.join(tmpdir(), "pglite-template-"));
  const file = path.join(dir, "migrated.tar");
  writeFileSync(file, new Uint8Array(await dump.arrayBuffer()));
  project.provide("pgliteTemplate", file);

  return () => rmSync(dir, { recursive: true, force: true });
}
