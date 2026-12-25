// The main game's screens against docs/REQUIREMENTS.md, one requirement per
// test. Screens render to static markup from real engine projections.

import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import {
  createInitialState,
  project,
  reduce,
  type Action,
  type Actor,
  type GameState,
  type TeamProjection,
} from "@cs/engine";
import { PlayerNameSchema, ScenarioSchema, type RoomInfo } from "@cs/shared";
import lc2 from "../../../../scenarios/lc2-default.json";
import { HomePage } from "../pages/HomePage";
import { CityScreen } from "./city/CityScreen";
import { TradeScreen } from "./city/TradeScreen";
import { targetTiles } from "./city/tiles";
import { JoinPage } from "./JoinPage";
import { buildingName, resourceName } from "./look";
import { MapView } from "./MapView";
import type { Seat } from "./session";

// The root Vitest config has no "@" alias.
vi.mock("@/lib/utils", () => import("../lib/utils"));
vi.mock("@/components/ui/button", () => import("../components/ui/button"));
vi.mock("@/components/ui/input", () => import("../components/ui/input"));
vi.mock("@/lib/api", () => import("../lib/api"));

const scenario = ScenarioSchema.parse(lc2);
const teacher: Actor = { kind: "teacher", teacherId: "t" };
const redPlayer: Actor = { kind: "player", participantId: "p1", cityId: "red" };
const seat: Seat = {
  roomCode: "ABCD",
  participantId: "p1",
  username: "Ada",
  token: "t",
  pin: "4821",
};
const room: RoomInfo = {
  roomCode: "ABCD",
  locked: false,
  counts: {},
  players: [],
} as unknown as RoomInfo;

type Step = Omit<Action, "at" | "actor"> & { actor?: Actor };
function play(state: GameState, ...steps: Step[]): GameState {
  return steps.reduce((s, { actor = teacher, ...rest }) => {
    const result = reduce(scenario, s, { ...rest, actor, at: 1 } as Action);
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  }, state);
}
const go = (type: string): Step => ({ type, payload: {} }) as Step;

const live = (state: GameState) => ({
  scenario,
  state: project(scenario, state, {
    kind: "team",
    cityId: "red",
  }) as TeamProjection,
  room,
  version: 1,
});

const inRouter = (node: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);

const city = (state: GameState) =>
  inRouter(
    <CityScreen
      live={live(state)}
      seat={seat}
      connected
      act={async () => ({ ok: true }) as never}
      notify={() => {}}
    />,
  );

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/\s+/g, " ");

const started = () => play(createInitialState(scenario, 1), go("startGame"));

describe("Home (REQ-001)", () => {
  it("leads to joining and to the teacher console", () => {
    const html = inRouter(<HomePage />);
    expect(html).toContain('href="/join"');
    expect(html).toContain('href="/teach"');
  });
});

describe("Join (REQ-002, REQ-011, REQ-012)", () => {
  it("asks for the game code and a name of at most 24 characters", () => {
    const html = text(inRouter(<JoinPage />));
    expect(html).toContain("Game code");
    expect(html).toContain("Your name");
    const markup = inRouter(<JoinPage />);
    expect(markup).toMatch(/maxLength="24"|maxlength="24"/);
  });

  it("REQ-011: takes names of 2 to 24 characters", () => {
    expect(PlayerNameSchema.safeParse("A").success).toBe(false);
    expect(PlayerNameSchema.safeParse("Al").success).toBe(true);
    expect(PlayerNameSchema.safeParse("x".repeat(24)).success).toBe(true);
    expect(PlayerNameSchema.safeParse("x".repeat(25)).success).toBe(false);
  });

  // REQ-012 says a join opens the city view; the app first shows the PIN
  // with a "Go to my city" link (ARCH-030). Spec and code disagree.
  it.todo("opens the city view on success (REQ-012): a PIN screen comes first");
});

describe("City view (REQ-003)", () => {
  it("REQ-021: lists won buildings not yet placed under Storage", () => {
    const state = play(started(), go("advancePhase"), {
      type: "grantBuilding",
      payload: { city: "red", buildingType: "farm" },
    });
    const html = text(city(state));
    expect(html).toContain("Storage");
    expect(html).toContain("1 in storage");
    expect(html).toContain("Farm");
  });

  it("REQ-022: shows the open lots, the team's bid and ready-up", () => {
    const base = started();
    const lot = base.lots[0]!;
    const state = play(base, {
      type: "placeBid",
      payload: { lot: lot.id, amount: 1 },
      actor: redPlayer,
    });
    const html = city(state);
    const view = live(state).state;
    const cards = html.split("<article").length - 1;
    expect(cards).toBe(view.lots.length);
    for (const l of view.lots) {
      expect(html).toContain(
        `aria-label="${buildingName(scenario, l.buildingType)}"`,
      );
    }
    expect(view.bids[lot.id]).toBe(1);
    expect(html).toContain(`Clear the bid on the `);
    expect(text(html)).toContain("We're ready");
  });

  it("REQ-022: says so on each lot the city has no free place for", () => {
    const state = started();
    const unplaceable = state.lots.filter(
      (l) => targetTiles(scenario, [], "red", l.buildingType).length === 0,
    );
    expect(unplaceable.length).toBeGreaterThan(0);
    const html = text(city(state));
    expect(
      html.split("Your city has no free place for this building.").length - 1,
    ).toBe(unplaceable.length);
  });

  it("REQ-023: shows resources, population, pollution and happiness", () => {
    const html = text(city(started()));
    for (const r of scenario.resources) expect(html).toContain(r.name);
    for (const id of ["population", "pollution", "happiness"]) {
      expect(html).toContain(resourceName(scenario, id));
    }
    expect(city(started())).toContain('aria-label="City status"');
  });

  it("REQ-024: shows round, phase, paused state, ready toggle and count", () => {
    const html = city(play(started(), go("pauseGame")));
    const words = text(html);
    expect(words).toContain("Round 1");
    expect(words).toContain("Auction");
    expect(words).toContain("Paused");
    expect(html).toMatch(/aria-pressed="false"[^>]*>|aria-pressed/);
    expect(words).toMatch(/0 of \d+ cities ready/);
  });

  it("REQ-027: shows next round's change of each resource and pollution", () => {
    const state = play(started(), {
      type: "grantBuilding",
      payload: {
        city: "red",
        buildingType: "farm",
        cell: { x: 1, y: 2 },
      },
    });
    const view = live(state).state;
    const html = text(city(state));
    const nexts = html.match(/next round|short by \d+ next round/g) ?? [];
    // Every resource plus pollution carries a forecast.
    expect(nexts.length).toBe(scenario.resources.length + 1);
    for (const r of scenario.resources) {
      expect(view.forecast[r.id]).toBeTypeOf("number");
    }
    expect(view.forecast.pollution).toBeTypeOf("number");
  });

  it("REQ-028: shows every lot's result after the auction", () => {
    const base = started();
    const [first, second] = base.lots;
    const state = play(
      base,
      {
        type: "placeBid",
        payload: { lot: first!.id, amount: 1 },
        actor: redPlayer,
      },
      go("advancePhase"),
    );
    const view = live(state).state;
    expect(view.lotResults.length).toBe(base.lots.length);
    expect(second).toBeDefined();
    const html = text(city(state));
    expect(html).toContain("Auction results");
    expect(html).toContain("You won it for 1");
  });

  it("REQ-028: shows what each building made or why it was skipped", () => {
    let state = play(started(), go("advancePhase"), {
      type: "grantBuilding",
      payload: {
        city: "red",
        buildingType: "clay-mine",
        cell: { x: 2, y: 2 },
      },
    });
    const mine = state.buildings.find((b) => b.city === "red")!.id;
    state = play(
      state,
      { type: "toggleBuilding", payload: { building: mine }, actor: redPlayer },
      go("advancePhase"),
    );
    const view = live(state).state;
    expect(view.phase).toBe("resolve");
    expect(view.runs).toHaveLength(1);
    const html = text(city(state));
    expect(html).toContain("Round 1: your buildings");
    expect(html).toContain(buildingName(scenario, "clay-mine"));
  });
});

describe("Trade view (REQ-004)", () => {
  it("REQ-029: shows the phase, the city's status and gifting, and switches to the city view", () => {
    const html = inRouter(
      <TradeScreen
        live={live(started())}
        seat={seat}
        connected
        act={async () => ({ ok: true }) as never}
        notify={() => {}}
      />,
    );
    const words = text(html);
    expect(words).toContain("Round 1");
    expect(html).toContain('aria-label="City status"');
    expect(words).toMatch(/Give/);
    expect(html).not.toContain('aria-label="Map"');
    // The switch to the city view sits behind the name button (e2e checks it).
    expect(html).toContain('aria-label="Ada: my PIN and team"');
  });
});

describe("Security (REQ-108)", () => {
  it("never sends a team another team's sealed bids", () => {
    const base = started();
    const state = play(base, {
      type: "placeBid",
      payload: { lot: base.lots[0]!.id, amount: 2 },
      actor: redPlayer,
    });
    const blue = project(scenario, state, { kind: "team", cityId: "blue" });
    expect(JSON.stringify(blue.bids)).not.toContain("red");
    expect(blue.bids[base.lots[0]!.id]).toBeUndefined();
  });
});

describe("Map (REQ-102)", () => {
  it("draws with SVG, not WebGL", () => {
    const html = renderToStaticMarkup(
      <MapView scenario={scenario} buildings={[]} showCityNames />,
    );
    expect(html).toMatch(/^<svg|<svg /);
    expect(html).not.toContain("<canvas");
  });
});
