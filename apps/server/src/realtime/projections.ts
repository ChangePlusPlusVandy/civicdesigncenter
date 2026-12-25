import { project, type GameState, type Projection } from "@cs/engine";
import type { Audience, Scenario } from "@cs/shared";

// Projects each audience once per state (ARCH-021, ARCH-023). A broadcast, a
// reconnect and a presence refresh at the same version reuse the projection
// instead of building it again. The engine never mutates a state, so a state
// object stands for its version; entries go when the state is collected.
const cache = new WeakMap<
  GameState,
  { scenario: Scenario; byAudience: Map<string, Projection> }
>();

export function projectionOf(
  scenario: Scenario,
  state: GameState,
  audience: Audience,
): Projection {
  let entry = cache.get(state);
  if (!entry || entry.scenario !== scenario) {
    entry = { scenario, byAudience: new Map() };
    cache.set(state, entry);
  }
  const key = keyOf(audience);
  let projection = entry.byAudience.get(key);
  if (!projection) {
    projection = project(scenario, state, audience);
    entry.byAudience.set(key, projection);
  }
  return projection;
}

function keyOf(audience: Audience): string {
  switch (audience.kind) {
    case "teacher":
    case "projector":
      return audience.kind;
    case "team":
      return JSON.stringify([audience.kind, audience.cityId]);
    case "player":
      return JSON.stringify([
        audience.kind,
        audience.cityId,
        audience.participantId,
      ]);
  }
}
