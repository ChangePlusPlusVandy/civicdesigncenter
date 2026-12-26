// Buying the next field of land early, and tapping a moment on the map
// (docs/IDLE-PROTOTYPE.md §Land and §Moments).

import { applyBundle, mapOf, payBundle } from "./economy.ts";
import { nextField } from "./land.ts";
import { MOMENTS, momentFor } from "./moments.ts";
import type { CityState, IdleState, ReduceResult } from "./types.ts";

// Pays for the city's next field of land and opens it. `field` names the one
// the student saw, so that a teammate's tap or a field that just opened for
// free never makes them buy the next, dearer one.
export function buyLand(
  state: IdleState,
  city: CityState,
  { field }: { field: number },
): ReduceResult {
  const next = nextField(mapOf(state), city);
  if (!next) {
    return {
      ok: false,
      error: { code: "NOT_ALLOWED", message: "All your land is open." },
    };
  }
  if (field !== next.field) {
    return {
      ok: false,
      error: {
        code: "NOT_ALLOWED",
        message:
          field < next.field
            ? "That land is already open."
            : "Open the nearer field first.",
      },
    };
  }
  if (city.coins < next.cost) {
    return {
      ok: false,
      error: { code: "CANT_AFFORD", message: `That costs ${next.cost} coins.` },
    };
  }
  const paid = applyBundle(city, { coins: next.cost }, -1);
  return {
    ok: true,
    state: {
      ...state,
      cities: { ...state.cities, [city.id]: { ...paid, land: next.field } },
    },
    events: [
      {
        type: "land.unlocked",
        city: city.id,
        payload: { field: next.field, reason: "bought", cost: next.cost },
      },
    ],
  };
}

// Takes the bonus of the moment showing for the city, if `startTick` names
// it and nobody on the team has tapped it yet. A bonus that would add
// nothing (storage full) is refused, so the moment stays to tap later.
export function tapMoment(
  state: IdleState,
  city: CityState,
  payload: { startTick: number },
): ReduceResult {
  const moment = momentFor(state, city);
  if (!moment || moment.startTick !== payload?.startTick) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "That moment has passed." },
    };
  }
  const { city: rewarded, paid } = payBundle(city, MOMENTS[moment.kind].reward);
  if (Object.keys(paid).length === 0) {
    return {
      ok: false,
      error: {
        code: "STORAGE_FULL",
        message: "Your storage is full. Use or sell some, then tap again.",
      },
    };
  }
  return {
    ok: true,
    state: {
      ...state,
      cities: { ...state.cities, [city.id]: rewarded },
      moments: { ...state.moments, [city.id]: moment.startTick },
    },
    events: [
      {
        type: "moment.claimed",
        city: city.id,
        payload: {
          kind: moment.kind,
          startTick: moment.startTick,
          reward: paid,
        },
      },
    ],
  };
}
