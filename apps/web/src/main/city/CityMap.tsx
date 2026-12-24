import { useState, type Ref } from "react";
import type { BuildingState, Cell, TeamProjection } from "@cs/engine";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  buildingName,
  buildingOf,
  cityName,
  cityOf,
  featureName,
  icon,
  kindLook,
} from "../look";
import { MapView } from "../MapView";
import { Confirm } from "../ui";
import type { Act } from "../useNotices";
import type { Live } from "../useRoom";
import { Things } from "./BuildingFacts";
import type { Situation } from "./rules";
import { TileInfo } from "./TileInfo";
import { contentOf, targetTiles, type Target } from "./tiles";

// REQ-020: the city's part of the map, with details of the chosen tile. While
// a stored building is being placed, only the tiles it may go on react.
export function CityMap({
  live,
  now,
  act,
  placing,
  onPlaced,
  className,
  ref,
}: {
  live: Live<TeamProjection>;
  now: Situation;
  act: Act;
  placing: BuildingState | undefined;
  onPlaced: () => void;
  className?: string;
  ref: Ref<HTMLElement>;
}) {
  const { scenario, state } = live;
  const city = cityOf(scenario, state.cityId)!;
  const [selected, setSelected] = useState<Cell | null>(null);
  const [chosen, setChosen] = useState<Cell | null>(null);
  const targets = placing
    ? targetTiles(scenario, state.buildings, city.id, placing.type)
    : [];
  const targetAt = (cell: Cell | null) =>
    targets.find((t) => t.x === cell?.x && t.y === cell.y);
  // Gone when a teammate builds there first.
  const target = targetAt(chosen);

  const label = (cell: Cell) => {
    const content = contentOf(scenario, state.buildings, cell);
    if (content.kind === "building") {
      const { type, running } = content.building;
      return `${buildingName(scenario, type)}, ${running ? "on" : "off"}`;
    }
    if (content.kind === "feature") {
      return featureName(scenario, content.feature);
    }
    if (content.city && content.city !== city.id) {
      return `land of ${cityName(scenario, content.city)}`;
    }
    const touches = content.touches.map((id) => featureName(scenario, id));
    return touches.length > 0
      ? `empty, touches ${touches.join(" and ")}`
      : "empty";
  };

  return (
    <section
      ref={ref}
      aria-label="Your map"
      className={cn(
        "grid min-w-0 scroll-mt-3 content-start items-start gap-3 md:grid-cols-2 lg:flex lg:min-h-0 lg:flex-col lg:items-stretch",
        className,
      )}
    >
      <div className="relative min-h-0 lg:flex-1">
        <MapView
          scenario={scenario}
          buildings={state.buildings}
          view={city.view}
          selected={placing ? chosen : selected}
          targets={targets}
          isClickable={placing ? (cell) => !!targetAt(cell) : undefined}
          onCell={placing ? setChosen : setSelected}
          cellLabel={label}
          className="w-full lg:absolute lg:inset-0 lg:h-full"
        >
          {placing && buildingOf(scenario, placing.type)?.adjacency
            ? targets
                .filter((t) => t.features.length > 0)
                .map((t) => <TouchMark key={`${t.x},${t.y}`} {...t} />)
            : null}
        </MapView>
      </div>
      <div
        aria-live="polite"
        className="rounded-2xl border bg-card px-4 py-2 lg:h-48 [@media(max-height:700px)]:lg:h-36 lg:shrink-0 lg:overflow-y-auto"
      >
        {placing ? (
          <Placing
            live={live}
            building={placing}
            targets={targets}
            onCancel={onPlaced}
          />
        ) : (
          <TileInfo cell={selected} {...{ live, now, act }} />
        )}
      </div>
      {placing && target ? (
        <Confirm
          title={`Build the ${buildingName(scenario, placing.type)} here?`}
          body={
            <>
              <Fit live={live} building={placing} target={target} />
              <p>You can&apos;t move it later.</p>
            </>
          }
          action="Build here"
          className="[&_button]:min-h-11"
          onConfirm={() => {
            const cell = { x: target.x, y: target.y };
            void act({
              type: "placeBuilding",
              payload: { building: placing.id, cell },
            }).then((reply) => {
              if (!reply.ok) return;
              // Shows the new building, with its switch.
              setSelected(cell);
              onPlaced();
            });
          }}
          onClose={() => setChosen(null)}
        />
      ) : null}
    </section>
  );
}

function Placing({
  live: { scenario },
  building,
  targets,
  onCancel,
}: {
  live: Live<TeamProjection>;
  building: BuildingState;
  targets: Target[];
  onCancel: () => void;
}) {
  const near = buildingOf(scenario, building.type)?.adjacency;
  const kind = near && kindLook(near.featureKind).name;
  let hint = "Tap a marked tile on the map.";
  if (targets.length === 0) {
    hint = near?.required
      ? `You have no free tile that touches ${kind}.`
      : "You have no free tile left.";
  }
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight">
          <span aria-hidden="true">{icon(building.type)}</span> Placing{" "}
          {buildingName(scenario, building.type)}
        </h2>
        <Button variant="outline" className="h-11" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p className="text-sm leading-6">{hint}</p>
      {near && targets.length > 0 ? (
        <p className="text-sm leading-6 text-muted-foreground">
          {near.required
            ? `It must touch ${kind}.`
            : targets.some((t) => t.features.length > 0)
              ? `★ marks tiles that touch ${kind} and get the bonus.`
              : `No free tile touches ${kind}, so it won't get the bonus.`}
        </p>
      ) : null}
    </>
  );
}

function Fit({
  live: { scenario },
  building,
  target,
}: {
  live: Live<TeamProjection>;
  building: BuildingState;
  target: Target;
}) {
  const near = buildingOf(scenario, building.type)?.adjacency;
  if (!near) return null;
  if (target.features.length === 0) {
    return (
      <p>
        It doesn&apos;t touch {kindLook(near.featureKind).name} here, so it gets
        no bonus.
      </p>
    );
  }
  const names = target.features.map((id) => featureName(scenario, id));
  const bonus = Object.values(near.bonusOutput).some((n) => n !== 0);
  return (
    <p>
      It touches {names.join(" and ")}
      {bonus ? (
        <>
          {" "}
          and gets{" "}
          <Things scenario={scenario} amounts={near.bonusOutput} plus />
        </>
      ) : null}
      .
    </p>
  );
}

function TouchMark({ x, y }: Target) {
  return (
    <text
      x={x + 0.5}
      y={y + 0.52}
      fontSize={0.42}
      textAnchor="middle"
      dominantBaseline="central"
      fill="#2d6a47"
      aria-hidden="true"
    >
      ★
    </text>
  );
}
