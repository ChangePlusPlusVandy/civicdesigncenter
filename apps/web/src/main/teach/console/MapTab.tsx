import { useState } from "react";
import {
  mapOf,
  placementError,
  tileAt,
  usableFeatures,
  type BuildingState,
  type Cell,
} from "@cs/engine";
import { Button } from "@/components/ui/button";
import {
  buildingName,
  buildingOf,
  cityName,
  cityOf,
  errorText,
  featureName,
  icon,
  kindLook,
  SKIP_REASONS,
} from "../../look";
import { MapView } from "../../MapView";
import { Amounts, CityDot, Confirm, Panel, Select } from "../../ui";
import { isRunning } from "./round";
import type { TabProps } from "./types";

// RULE-132, RULE-133: the whole map, and every city's buildings.
export function MapTab({ live, act }: TabProps) {
  const { scenario, state } = live;
  const [selected, setSelected] = useState<Cell | null>(null);
  const [removing, setRemoving] = useState<BuildingState | null>(null);
  const map = mapOf(scenario);
  const plotOf = (cell: Cell) => tileAt(map, cell.x, cell.y)?.plotOf ?? null;
  const editable = isRunning(state.phase);
  const building = state.buildings.find(
    (b) => b.cell && b.cell.x === selected?.x && b.cell.y === selected.y,
  );
  const plot = selected && plotOf(selected);
  const props = { live, act, editable, onRemove: setRemoving };

  return (
    <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_17rem] xl:grid-cols-[minmax(0,1fr)_20rem]">
      <Panel title="Map">
        <MapView
          scenario={scenario}
          buildings={state.buildings}
          selected={selected}
          isClickable={(cell) => plotOf(cell) !== null}
          onCell={setSelected}
          cellLabel={(cell) => {
            const b = state.buildings.find(
              (o) => o.cell?.x === cell.x && o.cell.y === cell.y,
            );
            return `${cityName(scenario, plotOf(cell))}, ${
              b
                ? `${buildingName(scenario, b.type)}, ${b.running ? "on" : "off"}`
                : "empty"
            }`;
          }}
          showCityNames
          className="mx-auto max-h-[max(24rem,calc(100dvh-18rem))] w-full"
        />
      </Panel>
      <div className="space-y-4">
        {building ? (
          <BuildingPanel {...props} building={building} />
        ) : selected && plot ? (
          <EmptyTilePanel {...props} city={plot} cell={selected} />
        ) : (
          <p className="rounded-2xl border bg-card p-4 text-sm leading-6 text-muted-foreground">
            Pick a building to switch it or remove it, or an empty tile in a
            city to add one. A green dot means the building is on.
          </p>
        )}
        <StoragePanel {...props} />
      </div>
      {removing ? (
        <Confirm
          title={`Remove the ${buildingName(scenario, removing.type)}?`}
          body={`${cityName(scenario, removing.city)} loses it for good and gets nothing back.`}
          action="Remove"
          onConfirm={() =>
            void act({
              type: "removeBuilding",
              payload: { building: removing.id },
            })
          }
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </div>
  );
}

type PartProps = TabProps & {
  editable: boolean;
  onRemove: (building: BuildingState) => void;
};

function BuildingPanel({
  live: { scenario, state },
  act,
  editable,
  onRemove,
  building: b,
}: PartProps & { building: BuildingState }) {
  const def = buildingOf(scenario, b.type);
  const run = state.report?.runs.find((r) => r.building === b.id);
  const near = def && b.cell ? usableFeatures(scenario, def, b.cell) : [];
  return (
    <Panel title={`${icon(b.type)} ${buildingName(scenario, b.type)}`}>
      <dl className="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">City</dt>
        <dd className="flex items-center gap-2">
          <CityDot color={cityOf(scenario, b.city)?.color} />
          {cityName(scenario, b.city)}
        </dd>
        <dt className="text-muted-foreground">Now</dt>
        <dd className="font-semibold">{b.running ? "On" : "Off"}</dd>
        {def ? (
          <>
            <dt className="text-muted-foreground">People</dt>
            <dd className="tabular-nums">{def.workers}</dd>
            <dt className="text-muted-foreground">Uses</dt>
            <dd>
              <Amounts scenario={scenario} amounts={def.upkeep} />
            </dd>
            <dt className="text-muted-foreground">Makes</dt>
            <dd>
              <Amounts scenario={scenario} amounts={def.output} />
            </dd>
          </>
        ) : null}
        {near.length > 0 ? (
          <>
            <dt className="text-muted-foreground">Next to</dt>
            <dd>{near.map((id) => featureName(scenario, id)).join(", ")}</dd>
          </>
        ) : null}
        {run ? (
          <>
            <dt className="text-muted-foreground">Last round</dt>
            <dd>
              {run.skipReason ? (
                `Didn't run: ${SKIP_REASONS[run.skipReason]}`
              ) : (
                <>
                  made <Amounts scenario={scenario} amounts={run.outputs} />
                </>
              )}
            </dd>
          </>
        ) : null}
      </dl>
      {editable ? (
        <div className="mt-4 flex gap-2">
          <Button
            className="flex-1"
            onClick={() =>
              void act({ type: "toggleBuilding", payload: { building: b.id } })
            }
          >
            Switch {b.running ? "off" : "on"}
          </Button>
          <Button variant="outline" onClick={() => onRemove(b)}>
            Remove…
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

function EmptyTilePanel({
  live: { scenario, state },
  act,
  editable,
  city,
  cell,
}: PartProps & { city: string; cell: Cell }) {
  return (
    <Panel title={`Empty tile in ${cityName(scenario, city)}`}>
      {editable ? (
        <>
          <p className="-mt-1 mb-2 text-sm text-muted-foreground">
            Add a building here. It costs nothing and starts switched off.
          </p>
          <ul className="space-y-1.5">
            {scenario.buildings.map((def) => {
              const error = placementError(scenario, state, city, def, cell);
              return (
                <li key={def.id}>
                  <Button
                    variant="outline"
                    className="h-auto min-h-10 w-full pointer-coarse:min-h-11 justify-start text-left whitespace-normal disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100"
                    disabled={error !== null}
                    onClick={() =>
                      void act({
                        type: "grantBuilding",
                        payload: { city, buildingType: def.id, cell },
                      })
                    }
                  >
                    <span aria-hidden="true">{icon(def.id)}</span>
                    <span>
                      {def.name}
                      {error ? (
                        <span className="block font-normal">
                          {error.error.code === "NEEDS_FEATURE"
                            ? `Must touch ${kindLook(def.adjacency!.featureKind).name}`
                            : errorText(error.error.code)}
                        </span>
                      ) : null}
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing stands here.</p>
      )}
    </Panel>
  );
}

function StoragePanel({
  live: { scenario, state },
  act,
  editable,
  onRemove,
}: PartProps) {
  const [city, setCity] = useState(scenario.cities[0]!.id);
  const [buildingType, setBuildingType] = useState(scenario.buildings[0]!.id);
  const stored = scenario.cities
    .map((c) => ({
      city: c,
      buildings: state.buildings.filter((b) => b.city === c.id && !b.cell),
    }))
    .filter((c) => c.buildings.length > 0);
  return (
    <Panel title="In storage">
      {stored.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No city has a building waiting to be placed.
        </p>
      ) : (
        <ul className="space-y-2 text-sm">
          {stored.map(({ city: c, buildings }) => (
            <li key={c.id}>
              <span className="flex items-center gap-2 font-semibold">
                <CityDot color={c.color} />
                {c.name}
              </span>
              <ul>
                {buildings.map((b) => (
                  <li
                    key={b.id}
                    className="flex min-h-10 items-center justify-between gap-2 pl-5"
                  >
                    <span>
                      <span aria-hidden="true">{icon(b.type)}</span>{" "}
                      {buildingName(scenario, b.type)}
                    </span>
                    {editable ? (
                      <Button
                        variant="ghost"
                        className="px-2 text-muted-foreground"
                        aria-label={`Remove ${buildingName(scenario, b.type)} from ${c.name}'s storage`}
                        onClick={() => onRemove(b)}
                      >
                        Remove…
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {editable ? (
        <form
          className="mt-3 space-y-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act({
              type: "grantBuilding",
              payload: { city, buildingType },
            });
          }}
        >
          <Select
            aria-label="Building to give"
            value={buildingType}
            onChange={(e) => setBuildingType(e.target.value)}
            className="w-full"
          >
            {scenario.buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="City that gets it"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full"
          >
            {scenario.cities.map((c) => (
              <option key={c.id} value={c.id}>
                to {c.name}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="outline" className="w-full">
            Add to storage
          </Button>
        </form>
      ) : null}
    </Panel>
  );
}
