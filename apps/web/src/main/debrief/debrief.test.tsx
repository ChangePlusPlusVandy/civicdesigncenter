import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createInitialState,
  project,
  reduce,
  type Action,
  type Actor,
  type GameState,
  type PublicRound,
} from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import { CityRecap } from "../city/CityRecap";
import { classOutcome, recapRounds } from "../city/recap";
import { ProjectorScreen } from "../projector/ProjectorScreen";
import { debriefOf, natureSeries, prompts } from "./debrief";
import { DebriefPanel } from "./DebriefPanel";

const scenario = ScenarioSchema.parse(lc2);
const teacher: Actor = { kind: "teacher", teacherId: "t" };
const red: Actor = { kind: "player", participantId: "p", cityId: "red" };
const step = { type: "advancePhase", payload: {}, actor: teacher } as const;
const end = { type: "endGame", payload: {}, actor: teacher } as const;
const show = (shown: boolean) =>
  ({ type: "showDebrief", payload: { shown }, actor: teacher }) as const;

function play(state: GameState, ...actions: Omit<Action, "at">[]): GameState {
  return actions.reduce((s, action) => {
    const result = reduce(scenario, s, { ...action, at: 1 } as Action);
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  }, state);
}

// Two rounds with red's lumber camp beside the west woods and a gift, then
// the end.
function finished(...more: Omit<Action, "at">[]): GameState {
  let state = play(
    createInitialState(scenario, 1),
    { type: "startGame", payload: {}, actor: teacher },
    step,
    {
      type: "grantBuilding",
      payload: {
        city: "red",
        buildingType: "lumber-camp",
        cell: { x: 1, y: 2 },
      },
      actor: teacher,
    },
  );
  const camp = state.buildings.find((b) => b.city === "red")!.id;
  state = play(
    state,
    { type: "toggleBuilding", payload: { building: camp }, actor: red },
    {
      type: "giftResource",
      payload: { to: "blue", resource: "food", amount: 1 },
      actor: red,
    },
    step,
    step,
    step,
    step,
    end,
    ...more,
  );
  return state;
}

// A record of rounds with nature falling, written out by hand.
const round = (
  n: number,
  fish: number,
  pollution: number,
  extra: Partial<PublicRound> = {},
): PublicRound => ({
  round: n,
  features: {
    "west-woods": { lumber: 100, animals: 30 },
    "east-woods": { lumber: 100, animals: n >= 2 ? 0 : 30 },
    lake: { fish, pollution },
    "clay-deposit": { clay: 30 },
    "copper-deposit": { copper: 30 },
  },
  cities: Object.fromEntries(
    scenario.cities.map((c) => [
      c.id,
      { stats: { population: 3 + n, happiness: 5, pollution: n }, wealth: 12 },
    ]),
  ),
  buildings: n * 2,
  uses: [
    {
      buildingType: "fishing-camp",
      feature: "lake",
      count: 2,
      change: { fish: -12 },
    },
    {
      buildingType: "farm",
      feature: "lake",
      count: 1,
      change: { pollution: 2 },
    },
  ],
  ...extra,
});
const rounds = [round(1, 38, 2), round(2, 20, 3), round(3, 12, 2)];

describe("the debrief's chart (REQ-071)", () => {
  it("sums each stock over the features that hold it, from the start", () => {
    const series = natureSeries(scenario, rounds);
    expect(series.map((s) => s.id)).toEqual([
      "lumber",
      "animals",
      "fish",
      "clay",
      "copper",
      "pollution",
    ]);
    const fish = series.find((s) => s.id === "fish")!;
    expect(fish.values).toEqual([50, 38, 20, 12]);
    expect(fish.place).toBe("the Lake");
    expect(fish.by).toEqual([
      { buildingType: "fishing-camp", name: "Fishing Camp", amount: 36 },
    ]);
    const pollution = series.find((s) => s.id === "pollution")!;
    expect(pollution.harvest).toBe(false);
    expect(pollution.by[0]).toMatchObject({ buildingType: "farm", amount: 6 });
  });

  it("marks where a feature's stock ran out, even when another still has some", () => {
    const animals = natureSeries(scenario, rounds).find(
      (s) => s.id === "animals",
    )!;
    expect(animals.values).toEqual([60, 60, 30, 30]);
    expect(animals.short).toBe("2 woods");
    expect(animals.gone).toEqual([{ round: 2, at: 2, where: "East Woods" }]);
  });

  it("marks a ran-out stock once, and never pollution", () => {
    const html = renderToStaticMarkup(
      <DebriefPanel
        debrief={debriefOf({
          scenario,
          rounds: [round(1, 0, 0), round(2, 0, 0)],
          gifts: [],
          endReason: null,
        })}
      />,
    );
    expect(html.match(/>Ran out</g)?.length).toBe(1);
    expect(html.match(/>East Woods ran out</g)?.length).toBe(1);
  });

  it("notes the buildings placed and the gifts given in each round", () => {
    const { notes } = debriefOf({
      scenario,
      rounds,
      gifts: [{ round: 1 }, { round: 1 }, { round: 3 }],
      endReason: "teacher",
    });
    expect(notes.map((n) => [n.built, n.gifts])).toEqual([
      [2, 2],
      [2, 0],
      [2, 1],
    ]);
    expect(notes[1]!.ranOut).toEqual(["Animals in East Woods"]);
  });
});

describe("questions for the class (REQ-071)", () => {
  const asked = prompts(
    { scenario, rounds, gifts: [], endReason: "teacher" },
    natureSeries(scenario, rounds),
  );

  it("start from what happened, at most four", () => {
    expect(asked).toHaveLength(4);
    expect(asked[0]).toBe(
      "Fish in the Lake dropped from 50 to 12 by round 3. Which buildings used it most?",
    );
    expect(asked[1]).toBe(
      "Animals in East Woods ran out in round 2. What did the cities that needed it do next?",
    );
    expect(asked[2]).toContain("Pollution in the Lake rose to 3.");
    expect(asked[2]).toContain("Farms added 6.");
  });

  it("never name a city (REQUIREMENTS §1)", () => {
    for (const c of scenario.cities) {
      expect(asked.join(" ")).not.toContain(c.name);
    }
  });

  it("say so when nature ran out, and when no round finished", () => {
    const out = prompts(
      { scenario, rounds, gifts: [], endReason: "resources_exhausted" },
      natureSeries(scenario, rounds),
    );
    expect(out[1]).toBe(
      "Nature had nothing left by round 3. What could the class have done to make it last longer?",
    );
    expect(
      prompts(
        { scenario, rounds: [], gifts: [], endReason: "teacher" },
        natureSeries(scenario, []),
      )[0],
    ).toMatch(/^No round finished/);
  });
});

describe("the debrief on the projector (REQ-071)", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { location: { host: "class.test" } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const screen = (state: GameState) =>
    renderToStaticMarkup(
      <ProjectorScreen
        connected
        live={{
          scenario,
          state: project(scenario, state, { kind: "projector" }),
          room: { roomCode: "ABCD", locked: false, counts: {}, players: [] },
          version: 3,
        }}
      />,
    );

  it("waits for the teacher: the closing card shows until then", () => {
    const html = screen(finished());
    expect(html).toContain('aria-labelledby="finale-title"');
    expect(html).not.toContain("How nature changed");
  });

  it("takes the closing card's place, without movement on a page opened after", () => {
    const html = screen(finished(show(true)));
    expect(html).toContain("How nature changed");
    expect(html).not.toContain('aria-labelledby="finale-title"');
    expect(html).not.toContain("animate-");
    // The map and the cities stay in view (REQ-030, REQ-031).
    expect(html).toContain('aria-label="Cities"');
    expect(html).toContain("<svg");
    // A table for screen readers.
    expect(html).toContain('<table class="sr-only">');
  });

  it("goes back to the closing card when the teacher hides it", () => {
    expect(screen(finished(show(true), show(false)))).toContain(
      'aria-labelledby="finale-title"',
    );
  });

  it("rises in, row by row, when shown while the page is open", () => {
    const html = renderToStaticMarkup(
      <DebriefPanel
        debrief={debriefOf({ scenario, rounds, gifts: [], endReason: null })}
        reveal
      />,
    );
    expect(html).toContain("animate-finale-in");
    expect(html.match(/animate-row-reveal/g)?.length).toBe(6 + 4);
  });
});

describe("a team's recap (REQ-073)", () => {
  const view = project(scenario, finished(), { kind: "team", cityId: "red" });

  it("lists the city's own rounds", () => {
    const [first] = recapRounds(scenario, view.recap!, view.gifts, "red");
    expect(first).toMatchObject({ round: 1, ran: 1, gave: 1, got: 0 });
    expect(first!.took).toEqual(["3 lumber from West Woods"]);
  });

  it("ties the city's share to what the class's nature lost", () => {
    const fell: typeof view.recap = view.recap!.map((r) => ({
      ...r,
      features: { ...r.features, "west-woods": { lumber: 40, animals: 30 } },
    }));
    expect(classOutcome(scenario, fell)).toEqual([
      "West Woods went from 100 to 40 lumber. Your buildings took 6 from it in all.",
    ]);
  });

  it("shows on the city view's report", () => {
    const html = renderToStaticMarkup(
      <CityRecap
        live={{ scenario, state: view, room: {} as never, version: 1 }}
      />,
    );
    expect(html).toContain("Your city, round by round");
    expect(html).toContain("Took 3 lumber from West Woods");
  });
});
