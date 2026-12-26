// Teacher downloads. The event log stays pseudonymous (research data);
// activity and reflections include names, since they're the teacher's own
// class records for discussion and grading.

import {
  getMap,
  type IdleState,
  type LoggedEvent,
  type RosterEntry,
} from "@cs/idle";
import { csvLine, type Cell } from "../csv.ts";

// The CSV downloads a teacher can ask for.
export type ExportKind = "activity" | "reflections" | "cities" | "events";
// Every CSV export, in the order the teacher page lists them.
export const EXPORT_KINDS: ExportKind[] = [
  "activity",
  "reflections",
  "cities",
  "events",
];

function csv(header: string[], rows: Cell[][]): string {
  return [header, ...rows].map(csvLine).join("");
}

// Builds one CSV export in pieces: per-student activity, reflections, each
// city's stats over time with its latest season report, or the pseudonymous
// event log (EVT-008). Cells a spreadsheet would run as formulas are defused.
// The event log is written a row at a time as `events` yields them, so a long
// log is never held whole.
export async function* exportCsv(
  kind: ExportKind,
  state: IdleState,
  roster: RosterEntry[],
  events: AsyncIterable<LoggedEvent> | Iterable<LoggedEvent>,
): AsyncGenerator<string> {
  const map = getMap(state.mapId);
  const cityName = (id: string) =>
    map.cities.find((c) => c.id === id)?.name ?? id;
  const nameOf = (id: string | null | undefined) =>
    roster.find((player) => player.playerId === id)?.name ?? "";

  switch (kind) {
    case "activity":
      yield csv(
        [
          "student",
          "city",
          "builds",
          "upgrades",
          "trades",
          "market_deals",
          "votes",
          "reflections",
          "policy_changes",
          "civic_actions",
        ],
        roster.map((player) => [
          player.name,
          cityName(player.cityId),
          player.contribution?.builds,
          player.contribution?.upgrades,
          player.contribution?.trades,
          player.contribution?.market,
          player.contribution?.votes,
          player.contribution?.reflections,
          player.contribution?.policies,
          player.contribution?.civic,
        ]),
      );
      return;
    case "reflections":
      yield csv(
        ["season", "city", "student", "day", "answer"],
        state.reflections.map((r) => [
          r.season,
          cityName(r.cityId),
          nameOf(r.participantId),
          r.tick,
          r.text,
        ]),
      );
      return;
    case "cities": {
      const rows: Cell[][] = [];
      for (const id of state.cityIds) {
        const city = state.cities[id];
        if (!city) continue;
        for (const point of city.history) {
          rows.push([
            "sample",
            cityName(id),
            "",
            point.tick,
            point.population,
            point.happiness,
            point.pollution,
            "",
            "",
            "",
          ]);
        }
        const report = city.lastReport;
        if (report) {
          rows.push([
            "latest_season",
            cityName(id),
            report.season,
            "",
            report.after.population,
            report.after.happiness,
            report.after.pollution,
            report.after.coins,
            report.commons.river.after,
            Math.round(
              (report.commons.westWoods.after +
                report.commons.eastWoods.after) /
                2,
            ),
          ]);
        }
      }
      yield csv(
        [
          "row",
          "city",
          "season",
          "day",
          "people",
          "happiness",
          "pollution",
          "coins",
          "river_health",
          "woods_health",
        ],
        rows,
      );
      return;
    }
    case "events":
      yield csvLine([
        "seq",
        "day",
        "time",
        "actor",
        "participant_id",
        "city",
        "type",
        "outcome",
        "error_code",
        "payload",
      ]);
      for await (const e of events) {
        yield csvLine([
          e.seq,
          e.tick,
          new Date(e.at).toISOString(),
          e.actor,
          e.participantId,
          e.city ? cityName(e.city) : "",
          e.type,
          e.outcome,
          e.errorCode,
          JSON.stringify(e.payload),
        ]);
      }
  }
}

// The "everything" download: the same text as JSON.stringify(
// { ...fields, events }, null, 2), with the events written one at a time.
export async function* exportJson(
  fields: Record<string, unknown>,
  events: AsyncIterable<LoggedEvent> | Iterable<LoggedEvent>,
): AsyncGenerator<string> {
  // `events` is the last key, so the text up to its empty array is the head.
  const whole = JSON.stringify({ ...fields, events: [] }, null, 2);
  const tail = "[]\n}";
  yield whole.slice(0, -tail.length);
  let first = true;
  for await (const e of events) {
    // Each event sits two levels in, so each of its lines gets four spaces.
    const text = JSON.stringify(e, null, 2).replace(/^/gm, "    ");
    yield first ? `[\n${text}` : `,\n${text}`;
    first = false;
  }
  yield first ? tail : "\n  ]\n}";
}

// The teacher's log view: the same text as JSON.stringify(events), written
// one event at a time.
export async function* logJson(
  events: AsyncIterable<LoggedEvent> | Iterable<LoggedEvent>,
): AsyncGenerator<string> {
  let first = true;
  for await (const e of events) {
    yield `${first ? "[" : ","}${JSON.stringify(e)}`;
    first = false;
  }
  yield first ? "[]" : "]";
}
