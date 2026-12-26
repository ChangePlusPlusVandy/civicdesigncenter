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
import { NATURE_GONE } from "../phaseCue";
import { FinaleCard } from "./FinaleCard";
import { finaleReason, finaleTitle, finaleTotals, natureLeft } from "./finale";
import { ProjectorScreen } from "./ProjectorScreen";

const scenario = ScenarioSchema.parse(lc2);
const teacher: Actor = { kind: "teacher", teacherId: "t" };
const red: Actor = { kind: "player", participantId: "p", cityId: "red" };
const step = { type: "advancePhase", payload: {}, actor: teacher } as const;
const end = { type: "endGame", payload: {}, actor: teacher } as const;

function play(state: GameState, ...actions: Omit<Action, "at">[]): GameState {
  return actions.reduce((s, action) => {
    const result = reduce(scenario, s, { ...action, at: 1 } as Action);
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  }, state);
}

const started = play(createInitialState(scenario, 1), {
  type: "startGame",
  payload: {},
  actor: teacher,
});

// Round 1 played through, with a running building and a gift, then ended.
function finished(...more: Omit<Action, "at">[]) {
  let state = play(started, step, {
    type: "grantBuilding",
    payload: { city: "red", buildingType: "farm", cell: { x: 2, y: 2 } },
    actor: teacher,
  });
  const farm = state.buildings.find((b) => b.city === "red")!.id;
  state = play(
    state,
    { type: "toggleBuilding", payload: { building: farm }, actor: red },
    {
      type: "giftResource",
      payload: { to: "blue", resource: "food", amount: 1 },
      actor: red,
    },
    ...more,
  );
  return project(scenario, state, { kind: "projector" });
}

describe("closing card text (REQ-038)", () => {
  it("counts the rounds", () => {
    const { lots, lotResults } = started;
    expect(finaleTitle({ round: 1, lots, lotResults })).toBe(
      "1 round together",
    );
    expect(finaleTitle({ round: 4, lots, lotResults })).toBe(
      "4 rounds together",
    );
  });

  it("claims no round for a game ended from the lobby", () => {
    expect(finaleTitle(play(createInitialState(scenario, 1), end))).toBe(
      "Game over",
    );
    // Ended in the auction, or after it: a round was played.
    for (const state of [started, play(started, step)]) {
      expect(finaleTitle(play(state, end))).toBe("1 round together");
    }
  });

  it("says why only when nature ran out", () => {
    expect(finaleReason("resources_exhausted")).toBe(NATURE_GONE);
    expect(finaleReason("teacher")).toBeNull();
    expect(finaleReason(null)).toBeNull();
  });

  it("adds up the whole class, without naming a city", () => {
    const view = finished(end);
    const cities = Object.values(view.cities);
    const sum = (stat: "population" | "pollution") =>
      String(cities.reduce((n, c) => n + c.stats[stat], 0));
    expect(finaleTotals(view)).toEqual([
      { label: "Buildings running", value: "1 of 1" },
      { label: "Gifts given", value: "1" },
      { label: "People in all cities", value: sum("population") },
      { label: "Pollution in all cities", value: sum("pollution") },
    ]);
  });

  it("sums each harvestable resource over nature, and leaves pollution out", () => {
    const view = project(
      scenario,
      play(started, {
        type: "adjustFeature",
        payload: { feature: "west-woods", stock: "lumber", value: 40 },
        actor: teacher,
      }),
      { kind: "projector" },
    );
    const left = natureLeft(scenario, view.features);
    expect(left.map((n) => n.id)).toEqual([
      "lumber",
      "clay",
      "copper",
      "fish",
      "animals",
    ]);
    expect(left[0]).toEqual({
      id: "lumber",
      name: "Lumber",
      left: 140,
      start: 200,
    });
  });
});

describe("closing card on the projector (REQ-038)", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { location: { host: "class.test" } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const screen = (state: ReturnType<typeof finished>) =>
    renderToStaticMarkup(
      <ProjectorScreen
        connected
        live={{
          scenario,
          state,
          room: { roomCode: "ABCD", locked: false, counts: {}, players: [] },
          version: 3,
        }}
      />,
    );
  const card = (html: string) =>
    /<section aria-labelledby="finale-title"[^]*?<\/section>/.exec(html)?.[0];

  it("shows the results at once, without movement, when the page opens after the end", () => {
    const html = card(screen(finished(end)));
    expect(html).toBeDefined();
    expect(html).not.toContain("animate-finale-in");
    expect(html).toContain("1 round together");
    expect(html).toContain("Buildings running");
    expect(html).toContain("Left in nature");
    // No win state (REQUIREMENTS §1): no city is ranked or named.
    for (const c of scenario.cities) expect(html).not.toContain(c.name);
    expect(html).not.toContain(NATURE_GONE);
  });

  it("is not there while the game runs", () => {
    expect(card(screen(finished()))).toBeUndefined();
  });

  it("keeps its place, hidden, when the game ends while the page is open", () => {
    // It rises in after the title card (FinaleCard.test.tsx). Its place is kept, hidden, so nothing jumps when it rises in.
    const html = renderToStaticMarkup(
      <FinaleCard scenario={scenario} state={finished(end)} rise />,
    );
    expect(html).toMatch(/^<section[^>]*class="[^"]*\binvisible\b/);
    expect(html).not.toContain("animate-finale-in");
  });

  it("takes the place of the results and nature, and keeps the gift list in view", () => {
    const html = screen(finished(end));
    expect(card(html)).not.toContain("absolute");
    expect(html).toContain('aria-label="Gifts"');
    expect(html).toMatch(/gave(<!-- -->)? to/);
    expect(html).not.toContain('aria-label="Nature"');
    expect(html).not.toContain('aria-label="Auction results"');
  });

  it("says nature ran out when that ended the game", () => {
    let state = play(started, step, step);
    for (const f of scenario.features) {
      for (const stock of Object.keys(f.stocks)) {
        state = play(state, {
          type: "adjustFeature",
          payload: { feature: f.id, stock, value: 0 },
          actor: teacher,
        });
      }
    }
    const view = project(scenario, play(state, step), { kind: "projector" });
    expect(view.endReason).toBe("resources_exhausted");
    expect(card(screen(view))).toContain(NATURE_GONE);
  });
});
