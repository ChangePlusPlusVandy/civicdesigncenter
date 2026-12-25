import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createInitialState,
  project,
  reduce,
  type Action,
  type Actor,
  type GameState,
} from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import { icon, resourceName, SKIP_REASONS } from "../look";
import { PHASE_CARD_MS } from "../phaseCue";
import { Cities, ProjectorScreen } from "./ProjectorScreen";
import { cityChanges, signed } from "./resolveCue";

const scenario = ScenarioSchema.parse(lc2);
const teacher: Actor = { kind: "teacher", teacherId: "t" };

function play(state: GameState, ...actions: Omit<Action, "at">[]): GameState {
  return actions.reduce((s, action) => {
    const result = reduce(scenario, s, { ...action, at: 1 } as Action);
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  }, state);
}
const step = { type: "advancePhase", payload: {}, actor: teacher } as const;

describe("projector view (REQ-031)", () => {
  // The screen shows the join address from window.location.
  beforeEach(() => {
    vi.stubGlobal("window", { location: { host: "class.test" } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the room code, round, phase and each city's public stats", () => {
    const state = play(
      createInitialState(scenario, 1),
      { type: "startGame", payload: {}, actor: teacher },
      step,
    );
    const view = project(scenario, state, { kind: "projector" });
    const html = renderToStaticMarkup(
      <ProjectorScreen
        live={{
          scenario,
          state: view,
          room: { roomCode: "ABCD12", locked: false, counts: {}, players: [] },
          version: 3,
        }}
        connected
      />,
    );
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text).toContain("ABCD12");
    expect(text).toContain(`Round ${state.round}`);
    expect(text).toContain("Build");
    for (const city of scenario.cities) {
      expect(text).toContain(city.name);
      const stats = view.cities[city.id]!;
      expect(text).toContain(String(stats.stats.population));
    }
  });
});

describe("round results (REQ-028)", () => {
  it("says why a building didn't run, for every reason the engine gives", () => {
    // Every skip reason the engine can report has plain words.
    const reasons = ["no_workers", "upkeep", "feature_depleted"] as const;
    for (const reason of reasons) {
      expect(SKIP_REASONS[reason]).toMatch(/\w{3,}/);
    }

    // A running building that can't pay its upkeep is reported as skipped.
    let state = play(
      createInitialState(scenario, 1),
      { type: "startGame", payload: {}, actor: teacher },
      step,
      {
        type: "grantBuilding",
        payload: {
          city: "red",
          buildingType: "clay-mine",
          cell: { x: 2, y: 2 },
        },
        actor: teacher,
      },
    );
    const building = state.buildings.find((b) => b.city === "red")!.id;
    state = play(state, {
      type: "toggleBuilding",
      payload: { building },
      actor: { kind: "player", participantId: "p", cityId: "red" },
    });
    for (const resource of scenario.resources) {
      state = play(state, {
        type: "adjustCity",
        payload: { city: "red", key: resource.id, value: 0 },
        actor: teacher,
      });
    }
    const view = project(scenario, play(state, step), {
      kind: "team",
      cityId: "red",
    });
    const run = view.runs.find((r) => r.building === building);
    expect(run?.skipReason).toBe("upkeep");
    expect(SKIP_REASONS[run!.skipReason!]).toBe(
      "not enough resources to run it",
    );
  });
});

describe("change chips when a round resolves (REQ-038)", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { location: { host: "class.test" } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const build = play(
    createInitialState(scenario, 1),
    { type: "startGame", payload: {}, actor: teacher },
    step,
  );
  const resolve = play(build, step);
  const before = project(scenario, build, { kind: "projector" });
  const after = project(scenario, resolve, { kind: "projector" });
  const room = { roomCode: "ABCD12", locked: false, counts: {}, players: [] };
  const text = (html: string) =>
    html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  it("shows each city's public changes, wiping in one city at a time", () => {
    const changes = cityChanges(before.cities, after.cities);
    const html = renderToStaticMarkup(
      <Cities
        live={{ scenario, state: after, room, version: 4 }}
        changes={changes}
      />,
    );
    expect(text(html)).toContain("This round");
    const shown = Object.values(changes).flat();
    expect(shown.length).toBeGreaterThan(0);
    for (const c of scenario.cities) {
      for (const { id, by } of changes[c.id]!) {
        expect(text(html)).toContain(
          `${signed(by)} ${icon(id)} ${resourceName(scenario, id).toLowerCase()}`,
        );
      }
    }
    // A wipe, never a fade, held back until the phase card has gone.
    const rows = html.match(/class="[^"]*animate-row-reveal[^"]*"[^>]*/g);
    expect(rows).toHaveLength(scenario.cities.length);
    scenario.cities.forEach((_, i) => {
      expect(rows![i]).toContain(`--row:${i}`);
      expect(rows![i]).toContain(`--after:${PHASE_CARD_MS}ms`);
    });
    expect(html).not.toContain("opacity");
  });

  it("shows no chips outside resolve or when opened mid-resolve", () => {
    for (const state of [before, after]) {
      const html = renderToStaticMarkup(
        <ProjectorScreen
          live={{ scenario, state, room, version: 4 }}
          connected
        />,
      );
      expect(text(html)).not.toContain("This round");
    }
  });
});
