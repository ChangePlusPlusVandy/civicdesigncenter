import type { BuildingState, TeamProjection } from "@cs/engine";
import { Button } from "@/components/ui/button";
import { buildingName, icon, resourceName } from "../look";
import { Panel } from "../ui";
import type { Act } from "../useNotices";
import type { Live } from "../useRoom";
import { BuildingFacts, Things } from "./BuildingFacts";
import { BuildingSwitch } from "./BuildingSwitch";
import { Blocked, Warning } from "./controls";
import { blocked, freeWorkers, shortBy, type Situation } from "./rules";

// REQ-021: buildings waiting for a place, and a switch for each placed one.
export function BuildPanel({
  live,
  now,
  act,
  placing,
  onPlace,
}: {
  live: Live<TeamProjection>;
  now: Situation;
  act: Act;
  // The stored building the player is choosing a tile for.
  placing: string | null;
  onPlace: (building: string | null) => void;
}) {
  const { scenario, state } = live;
  const own = state.buildings.filter((b) => b.city === state.cityId);
  const stored = own.filter((b) => !b.cell);
  const placed = own.filter((b) => b.cell);
  const reason = blocked("placeBuilding", now);
  const short = scenario.resources
    .map((r) => ({
      id: r.id,
      name: resourceName(scenario, r.id).toLowerCase(),
      by: shortBy(state.city?.resources[r.id] ?? 0, state.forecast[r.id] ?? 0),
    }))
    .filter((r) => r.by > 0);
  const allBusy = placed.some(
    (b) => !b.running && !freeWorkers(scenario, state, b.type),
  );

  return (
    <div className="flex flex-col gap-3">
      <Blocked reason={reason} />
      {state.phase === "build" && short.length > 0 ? (
        <Warning>
          Next round you would be short of{" "}
          {short.map((r) => `${r.name} (by ${r.by})`).join(" and ")}.
          {short.some((r) => r.id !== "food")
            ? " Buildings that can't get what they use won't run."
            : null}
          {/* People eat too, and food feeds happiness (RULE-080, RULE-081). */}
          {short.some((r) => r.id === "food")
            ? " When food runs out, happiness can drop."
            : null}
        </Warning>
      ) : null}
      <section aria-label="Storage" className="flex flex-col gap-3">
        <h2 className="text-base font-semibold tracking-tight">Storage</h2>
        {stored.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing here. Buildings you win in the auction wait here until you
            place them.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {stored.map((b) => (
              <li
                key={b.id}
                className="flex flex-col gap-2 rounded-2xl border bg-card p-3"
              >
                <Name live={live} building={b} />
                <BuildingFacts scenario={scenario} type={b.type} />
                {placing === b.id ? (
                  <Button
                    variant="outline"
                    className="mt-auto h-11"
                    onClick={() => onPlace(null)}
                  >
                    Cancel placing
                  </Button>
                ) : (
                  <Button
                    className="mt-auto h-11"
                    disabled={reason !== null}
                    onClick={() => onPlace(b.id)}
                  >
                    Choose a place
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {placed.length > 0 ? (
        <Panel
          title="On your map"
          aside={
            <span className="text-sm text-muted-foreground tabular-nums">
              {state.workers} of {state.city?.stats.population} people working
            </span>
          }
        >
          {allBusy ? (
            <p className="mb-1 text-sm text-muted-foreground">
              Everyone is working. Switch a building off before you switch
              another on.
            </p>
          ) : null}
          <ul className="divide-y">
            {placed.map((b) => (
              <PlacedRow key={b.id} {...{ live, now, act, building: b }} />
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

function PlacedRow(props: {
  live: Live<TeamProjection>;
  now: Situation;
  act: Act;
  building: BuildingState;
}) {
  const { live, building } = props;
  const def = live.scenario.buildings.find((b) => b.id === building.type);
  return (
    <li className="flex items-center gap-3 py-1">
      <div className="min-w-0 flex-1 text-sm leading-6">
        <Name live={live} building={building} />
        {def ? (
          <p className="flex flex-wrap gap-x-4 text-muted-foreground">
            <span>
              Uses <Things scenario={live.scenario} amounts={def.upkeep} />
            </span>
            <span>
              Makes <Things scenario={live.scenario} amounts={def.output} />
            </span>
          </p>
        ) : null}
      </div>
      <BuildingSwitch {...props} />
    </li>
  );
}

function Name({
  live,
  building,
}: {
  live: Live<TeamProjection>;
  building: BuildingState;
}) {
  return (
    <h3 className="text-base font-semibold">
      <span aria-hidden="true">{icon(building.type)}</span>{" "}
      {buildingName(live.scenario, building.type)}
    </h3>
  );
}
