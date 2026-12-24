// The teacher's CSV downloads (REQ-060). Players appear only as participant
// ids; usernames are never selected (EVT-008, REQ-061).

import { and, asc, eq, gt } from "drizzle-orm";
import type { GameExportFile, Scenario } from "@cs/shared";
import { eventPayloads } from "@cs/shared/catalog";
import { csvLine } from "../csv.ts";
import { events, teams } from "../db/drizzle-schema.ts";
import type { Db } from "../realtime/index.ts";

const PAGE = 500;

// Yields the file in pieces, so a long log is never held whole.
export function exportCsv(
  file: GameExportFile,
  db: Db,
  gameId: number,
  scenario: Scenario,
): AsyncGenerator<string> {
  return file === "events.csv"
    ? eventsCsv(db, gameId)
    : snapshotsCsv(db, gameId, scenario);
}

// The envelope's columns (EVENTS §3); `city` is the team's scenario id.
async function* eventsCsv(db: Db, gameId: number) {
  yield csvLine([
    "game_id",
    "seq",
    "version",
    "round",
    "phase",
    "server_timestamp",
    "actor_type",
    "participant_id",
    "teacher_id",
    "city",
    "type",
    "outcome",
    "error_code",
    "client_action_id",
    "schema_version",
    "payload",
  ]);
  for await (const { event: e, city } of rowsOf(db, gameId)) {
    yield csvLine([
      e.game_id,
      e.seq,
      e.version,
      e.round,
      e.phase,
      e.server_timestamp.toISOString(),
      e.actor_type,
      e.participant_id,
      e.teacher_id,
      city,
      e.type,
      e.outcome,
      e.error_code,
      e.client_action_id,
      e.schema_version,
      JSON.stringify(e.payload),
    ]);
  }
}

// One row per team per round, from the round.snapshot events (EVT-007).
async function* snapshotsCsv(db: Db, gameId: number, scenario: Scenario) {
  const resources = scenario.resources.map((r) => r.id);
  yield csvLine([
    "game_id",
    "round",
    "server_timestamp",
    "city",
    "population",
    "happiness",
    "pollution",
    ...resources,
    "buildings",
    "buildings_running",
  ]);
  for await (const { event: e } of rowsOf(db, gameId, "round.snapshot")) {
    const snapshot = eventPayloads["round.snapshot"].parse(e.payload);
    for (const team of snapshot.teams as TeamRecord[]) {
      const owned = snapshot.ownedFactories.filter((b) => b.city === team.team);
      yield csvLine([
        e.game_id,
        e.round,
        e.server_timestamp.toISOString(),
        team.team,
        team.population,
        team.happiness,
        team.pollution,
        ...resources.map((id) => team.resources[id] ?? 0),
        owned.length,
        owned.filter((b) => b.running).length,
      ]);
    }
  }
}

// What the engine puts in round.snapshot's `teams`; the catalog keeps the
// records loose (EVENTS §5.2).
type TeamRecord = {
  team: string;
  population: number;
  happiness: number;
  pollution: number;
  resources: Record<string, number>;
};

async function* rowsOf(db: Db, gameId: number, type?: string) {
  let after = 0;
  for (;;) {
    const page = await db
      .select({ event: events, city: teams.city_key })
      .from(events)
      .leftJoin(teams, eq(teams.team_id, events.team_id))
      .where(
        and(
          eq(events.game_id, gameId),
          gt(events.seq, after),
          type === undefined ? undefined : eq(events.type, type),
        ),
      )
      .orderBy(asc(events.seq))
      .limit(PAGE);
    yield* page;
    if (page.length < PAGE) return;
    after = page.at(-1)!.event.seq;
  }
}
