import type { ReactNode } from "react";
import type { BuildingRun, TeamProjection } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import {
  buildingName,
  featureName,
  icon,
  num,
  resourceName,
  SKIP_REASONS,
} from "../look";
import { Change, Panel } from "../ui";
import type { Live } from "../useRoom";
import { Things } from "./BuildingFacts";
import { Warning } from "./controls";
import { roundRows, rows, type Row } from "./report";

// RULE-070, RULE-086: what the last round did to the city.
export function RoundReport({ live }: { live: Live<TeamProjection> }) {
  const { scenario, state } = live;
  const { change, runs, spill } = state;
  if (!change) {
    return (
      <p aria-live="polite" className="text-sm leading-6 text-muted-foreground">
        The report shows up here after the round runs.
      </p>
    );
  }
  const round = `Round ${state.reportRound ?? state.round}`;
  const table = roundRows(runs, change, spill);
  const row = (id: string) => table.find((r) => r.id === id)!;
  const stopped = change.stopped.map((id) => {
    const building = state.buildings.find((b) => b.id === id);
    return building ? buildingName(scenario, building.type) : "A building";
  });
  return (
    <div aria-live="polite" className="flex flex-col gap-3">
      {stopped.length > 0 ? (
        <Warning>
          You have fewer people now, so these switched off: {stopped.join(", ")}
          .
        </Warning>
      ) : null}
      <Panel title={`${round}: your buildings`}>
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No building was switched on, so nothing was made.
          </p>
        ) : (
          <ul className="divide-y text-sm leading-6">
            {runs.map((run) => (
              <RunRow key={run.building} scenario={scenario} run={run} />
            ))}
          </ul>
        )}
      </Panel>
      <Panel title={`${round}: your city`}>
        <ChangeTable scenario={scenario} rows={table} />
        <ul className="mt-3 space-y-1 text-sm leading-6 text-muted-foreground">
          <Why row={row("happiness")}>
            {{
              up: "Happiness went up: enough food and wealth, not too much pollution.",
              down: "Happiness went down: too much pollution for the food and wealth you have.",
            }}
          </Why>
          <Why row={row("population")}>
            {{
              up: "People moved in because your city is happy.",
              down: "People left because your city isn't happy enough.",
            }}
          </Why>
          {spill > 0 ? (
            <li>{spill} of your pollution came from dirty water nearby.</li>
          ) : null}
        </ul>
      </Panel>
    </div>
  );
}

function Why({
  row,
  children,
}: {
  row: Row;
  children: { up: string; down: string };
}) {
  if (row.after === row.before) return null;
  return <li>{row.after > row.before ? children.up : children.down}</li>;
}

function RunRow({ scenario, run }: { scenario: Scenario; run: BuildingRun }) {
  let result: ReactNode;
  if (run.skipReason) {
    result = (
      <span className="text-accent-foreground">
        ✕ Didn&apos;t run: {SKIP_REASONS[run.skipReason]}
      </span>
    );
  } else {
    result = (
      <span className="flex flex-wrap gap-x-4">
        <span>
          Used <Things scenario={scenario} amounts={run.inputs} />
        </span>
        <span>
          Made <Things scenario={scenario} amounts={run.outputs} plus />
        </span>
        {run.feature ? (
          <span className="text-muted-foreground">
            with {featureName(scenario, run.feature)}
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <li className="grid gap-x-4 py-1.5 sm:grid-cols-[9rem_1fr]">
      <span className="font-semibold">
        <span aria-hidden="true">{icon(run.buildingType)}</span>{" "}
        {buildingName(scenario, run.buildingType)}
      </span>
      {result}
    </li>
  );
}

function ChangeTable({
  scenario,
  rows,
  labels = ["Before", "After"],
}: {
  scenario: Scenario;
  rows: Row[];
  labels?: [string, string];
}) {
  return (
    <table className="w-full max-w-md text-sm leading-7 tabular-nums">
      <thead>
        <tr className="text-right text-muted-foreground [&_th]:font-normal">
          <th className="text-left">
            <span className="sr-only">What</span>
          </th>
          <th>{labels[0]}</th>
          <th>{labels[1]}</th>
          <th>Change</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="border-t text-right">
            <th className="text-left font-medium">
              <span aria-hidden="true">{icon(r.id)}</span>{" "}
              {resourceName(scenario, r.id)}
            </th>
            <td>{num(r.before)}</td>
            <td className="font-semibold">{num(r.after)}</td>
            <td>
              <Change
                value={r.after - r.before}
                goodWhenUp={r.id !== "pollution"}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function FinalSummary({
  live: { scenario, state },
}: {
  live: Live<TeamProjection>;
}) {
  if (!state.city) return null;
  const { resources, stats } = scenario.start;
  const running = state.buildings.filter(
    (b) => b.city === state.cityId && b.running,
  ).length;
  return (
    <Panel title="Your city at the end">
      <p className="mb-3 text-sm leading-6">
        {state.endReason === "resources_exhausted"
          ? "The game ended because nature has nothing left to take."
          : "Your teacher ended the game."}{" "}
        You had {running} {running === 1 ? "building" : "buildings"} running.
      </p>
      <ChangeTable
        scenario={scenario}
        labels={["Start", "End"]}
        rows={rows(
          { resources, ...stats },
          { resources: state.city.resources, ...state.city.stats },
        )}
      />
    </Panel>
  );
}
