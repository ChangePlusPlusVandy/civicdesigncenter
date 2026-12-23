import type { BuildingState, TeamProjection } from "@cs/engine";
import { buildingName } from "../look";
import type { Act } from "../useNotices";
import type { Live } from "../useRoom";
import { Switch } from "./controls";
import { blocked, freeWorkers, type Situation } from "./rules";

// RULE-062, RULE-063.
export function BuildingSwitch({
  live: { scenario, state },
  now,
  act,
  building,
}: {
  live: Live<TeamProjection>;
  now: Situation;
  act: Act;
  building: BuildingState;
}) {
  const noWorkers =
    !building.running && !freeWorkers(scenario, state, building.type);
  return (
    <Switch
      label={buildingName(scenario, building.type)}
      on={building.running}
      disabled={blocked("toggleBuilding", now) !== null || noWorkers}
      onToggle={() =>
        void act({ type: "toggleBuilding", payload: { building: building.id } })
      }
    />
  );
}
