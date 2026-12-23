import { useState, type ReactNode } from "react";
import type { BuildingState, Cell, TeamProjection } from "@cs/engine";
import { Button } from "@/components/ui/button";
import {
  buildingName,
  buildingOf,
  cityName,
  featureName,
  icon,
  kindLook,
  resourceName,
} from "../look";
import { Confirm } from "../ui";
import type { Act } from "../useNotices";
import type { Live } from "../useRoom";
import { BuildingFacts, Fact, Things } from "./BuildingFacts";
import { BuildingSwitch } from "./BuildingSwitch";
import { blocked, type Situation } from "./rules";
import { contentOf } from "./tiles";

type Props = {
  live: Live<TeamProjection>;
  now: Situation;
  act: Act;
};

// What stands on the tile the player tapped.
export function TileInfo({ cell, ...props }: Props & { cell: Cell | null }) {
  const { scenario, state } = props.live;
  if (!cell) {
    const nature = scenario.features.filter(
      (f) => Object.keys(state.features[f.id]?.stocks ?? {}).length > 0,
    );
    return (
      <>
        <p className="text-sm leading-6 text-muted-foreground">
          Tap the map to see what is there. A green dot means a building is on.
        </p>
        <h2 className="mt-2 text-sm font-semibold">Nature near you</h2>
        {nature.map((f) => (
          <div key={f.id} className="flex flex-wrap gap-x-4 text-sm leading-6">
            <span>
              <span aria-hidden="true">{kindLook(f.kind).icon}</span> {f.name}
            </span>
            <Things
              scenario={scenario}
              amounts={state.features[f.id]!.stocks}
              zeros
            />
          </div>
        ))}
        {nature.length === 0 ? (
          <p className="text-sm text-muted-foreground">None in view.</p>
        ) : null}
      </>
    );
  }
  const content = contentOf(scenario, state.buildings, cell);
  if (content.kind === "building") {
    return (
      <BuildingInfo
        key={content.building.id}
        {...props}
        building={content.building}
        touches={content.touches}
      />
    );
  }
  if (content.kind === "feature") {
    const start = scenario.features.find((f) => f.id === content.feature);
    const stocks = Object.entries(
      state.features[content.feature]?.stocks ?? {},
    );
    return (
      <>
        <Title
          icon={kindLook(start?.kind ?? "").icon}
          name={featureName(scenario, content.feature)}
        />
        {stocks.length > 0 ? (
          <ul className="mt-1 text-sm leading-6 tabular-nums">
            {stocks.map(([id, n]) => (
              <li key={id}>
                <span aria-hidden="true">{icon(id)}</span> {n}{" "}
                {resourceName(scenario, id).toLowerCase()}
                <span className="text-muted-foreground">
                  {" "}
                  · {start?.stocks[id] ?? 0} at the start
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            You can&apos;t build here.
          </p>
        )}
      </>
    );
  }
  const own = content.city === state.cityId;
  return (
    <>
      <Title
        icon={own ? "🏗️" : "◻️"}
        name={
          own
            ? "Empty land"
            : content.city
              ? `Land of ${cityName(scenario, content.city)}`
              : "Open land"
        }
      />
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        {own ? "You can build here. " : "You can't build here. "}
        {own && content.touches.length > 0
          ? `It touches ${content.touches.map((id) => featureName(scenario, id)).join(" and ")}.`
          : null}
      </p>
    </>
  );
}

function BuildingInfo({
  live,
  now,
  act,
  building,
  touches,
}: Props & { building: BuildingState; touches: string[] }) {
  const { scenario, state } = live;
  const [removing, setRemoving] = useState(false);
  const own = building.city === state.cityId;
  const name = buildingName(scenario, building.type);
  const near = buildingOf(scenario, building.type)?.adjacency;
  const reason = blocked("removeBuilding", now);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <Title
          icon={icon(building.type)}
          name={own ? name : `${name} (${cityName(scenario, building.city)})`}
        />
        {own ? (
          <div className="flex items-center gap-1">
            <BuildingSwitch {...{ live, now, act, building }} />
            <Button
              variant="outline"
              className="h-11 px-3"
              disabled={reason !== null}
              onClick={() => setRemoving(true)}
            >
              Remove
            </Button>
          </div>
        ) : (
          <span className="text-sm font-semibold">
            {building.running ? "On" : "Off"}
          </span>
        )}
      </div>
      {/* Two columns on a short laptop window, so the map keeps its size. */}
      <BuildingFacts
        scenario={scenario}
        type={building.type}
        className="[@media(max-height:700px)]:lg:grid-cols-[auto_1fr_auto_1fr]"
      >
        {near ? (
          <Fact name="Touches">
            {touches.length > 0
              ? `✓ ${touches.map((id) => featureName(scenario, id)).join(" and ")}`
              : `✕ no ${kindLook(near.featureKind).name}`}
          </Fact>
        ) : null}
      </BuildingFacts>
      {own && reason ? (
        <p className="mt-1 text-sm leading-5 text-muted-foreground">{reason}</p>
      ) : null}
      {removing ? (
        <Confirm
          title={`Remove the ${name}?`}
          body="It is gone for good."
          action="Remove it"
          className="[&_button]:min-h-11"
          onConfirm={() =>
            void act({
              type: "removeBuilding",
              payload: { building: building.id },
            })
          }
          onClose={() => setRemoving(false)}
        />
      ) : null}
    </>
  );
}

function Title({ icon, name }: { icon: ReactNode; name: string }) {
  return (
    <h2 className="text-base font-semibold tracking-tight">
      <span aria-hidden="true">{icon}</span> {name}
    </h2>
  );
}
