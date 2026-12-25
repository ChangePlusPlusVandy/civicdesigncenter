// The facilitator console and the new-game form against
// docs/REQUIREMENTS.md §3.4 – §3.6, one requirement per test.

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
  type TeacherProjection,
} from "@cs/engine";
import { ScenarioSchema, type RoomInfo, type Scenario } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import { AuctionTab } from "./console/AuctionTab";
import { CitiesTab } from "./console/CitiesTab";
import { DebugTab } from "./console/DebugTab";
import { MapTab } from "./console/MapTab";
import { NatureTab } from "./console/NatureTab";
import { ToolsTab } from "./console/ToolsTab";
import { Customizer } from "./customize/Customizer";
import { edit, problemsOf, startDraft, toScenario } from "./customize/draft";

// The root Vitest config has no "@" alias.
vi.mock("@/lib/utils", () => import("../../lib/utils"));
vi.mock("@/components/ui/button", () => import("../../components/ui/button"));
vi.mock("@/components/ui/input", () => import("../../components/ui/input"));
vi.mock("@/lib/api", () => import("../../lib/api"));

const scenario = ScenarioSchema.parse(lc2);
const teacher: Actor = { kind: "teacher", teacherId: "t" };
const room = {
  roomCode: "ABCD",
  locked: false,
  counts: {},
  players: [],
} as unknown as RoomInfo;
const act = async () => ({ ok: true }) as never;

function play(state: GameState, ...actions: Omit<Action, "at">[]) {
  return actions.reduce((s, action) => {
    const result = reduce(scenario, s, { ...action, at: 1 } as Action);
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  }, state);
}

// Red has sealed a bid of 3 on the first lot.
const base = play(createInitialState(scenario, 1), {
  type: "startGame",
  payload: {},
  actor: teacher,
});
const lot = base.lots[0]!;
const bidding = play(base, {
  type: "placeBid",
  payload: { lot: lot.id, amount: 3 },
  actor: { kind: "player", participantId: "p1", cityId: "red" },
});
const live = {
  scenario,
  state: project(scenario, bidding, {
    kind: "teacher",
  }) as TeacherProjection,
  room,
  version: 4,
};
const game = {
  gameId: 7,
  roomCode: "ABCD",
  projectorKey: "k",
  scenario,
} as never;

const html = (node: ReactElement) =>
  renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/\s+/g, " ");

describe("Facilitator console (REQ-006)", () => {
  it("REQ-043: the teacher's state holds every sealed bid, and shows it", () => {
    expect(live.state.bids[lot.id]).toEqual({ red: 3 });
    const shown = text(
      html(
        <AuctionTab
          live={live}
          act={act}
          hideBids={false}
          onHideBids={() => {}}
        />,
      ),
    );
    expect(shown).toContain("Red City");
    expect(shown).toMatch(/\b3\b/);
    expect(shown).toContain("Hide bids");
  });

  it("REQ-046: hides sealed bid amounts while bids are hidden", () => {
    const shown = html(
      <AuctionTab live={live} act={act} hideBids onHideBids={() => {}} />,
    );
    expect(text(shown)).toContain("Show bids");
    expect(text(shown)).toContain(
      "Bids are hidden in case your screen is mirrored.",
    );
    // Which city bid may show; the amount must not.
    const row = shown.slice(shown.indexOf("<li"), shown.indexOf("</li>"));
    expect(text(row)).not.toMatch(/\b3\b/);
  });

  it("REQ-048: the raw projection stays shut while bids are hidden", () => {
    const shut = text(
      html(<DebugTab live={live} gameId={7} hideBids onHideBids={() => {}} />),
    );
    expect(shut).toContain("Show raw data and bids");
    expect(shut).not.toContain("State, version");
    const open = text(
      html(
        <DebugTab
          live={live}
          gameId={7}
          hideBids={false}
          onHideBids={() => {}}
        />,
      ),
    );
    expect(open).toContain("State, version 4");
    expect(open).toContain("Event log");
  });

  it("REQ-045: adjusts lots, buildings, cities, feature stocks and resets", () => {
    const parts = { live, act };
    const auction = text(
      html(<AuctionTab {...parts} hideBids onHideBids={() => {}} />),
    );
    expect(auction).toContain("Random building"); // add a lot
    const cities = text(html(<CitiesTab {...parts} />));
    expect(cities).toContain("Click a number to change it.");
    for (const r of scenario.resources) expect(cities).toContain(r.name);
    const map = html(<MapTab {...parts} />);
    expect(map).toContain('aria-label="Building to give"');
    expect(map).toContain('aria-label="City that gets it"');
    const nature = text(html(<NatureTab {...parts} />));
    expect(nature).toContain("Click a number to change it.");
    const tools = text(
      html(<ToolsTab {...parts} game={game} notify={() => {}} />),
    );
    for (const reset of [
      "Reset cities",
      "Reset nature",
      "Remove all buildings",
    ]) {
      expect(tools).toContain(reset);
    }
  });

  it("REQ-060: offers events.csv and snapshots.csv for download", () => {
    const tools = text(
      html(<ToolsTab live={live} act={act} game={game} notify={() => {}} />),
    );
    expect(tools).toContain("Download the data");
    expect(tools).toContain("events.csv");
    expect(tools).toContain("snapshots.csv");
  });
});

describe("New-game form (REQ-050 – REQ-053)", () => {
  const customizer = (scenarios: Scenario[]) =>
    html(
      <Customizer
        scenarios={scenarios}
        onCreated={() => {}}
        onCancel={() => {}}
      />,
    );
  const createButton = (markup: string) =>
    /<button[^>]*>(?:(?!<\/button>).)*Create game<\/button>/s.exec(markup)![0];

  it("REQ-050: the rules come from a scenario file the zod schema checks", () => {
    expect(ScenarioSchema.safeParse(lc2).success).toBe(true);
    expect(ScenarioSchema.safeParse({ ...lc2, cities: "red" }).success).toBe(
      false,
    );
  });

  it("REQ-051: offers to upload and download a scenario file", () => {
    const words = text(customizer([scenario]));
    expect(words).toContain("Upload scenario");
    expect(words).toMatch(/Download/);
  });

  it("REQ-053: finds schema problems and won't create an invalid game", () => {
    const fresh = startDraft(scenario);
    expect(problemsOf(toScenario(fresh))).toEqual([]);
    const broken = toScenario(edit(fresh, "cities.0.name", ""));
    expect(problemsOf(broken).length).toBeGreaterThan(0);
    expect(ScenarioSchema.safeParse(broken).success).toBe(false);

    expect(createButton(customizer([scenario]))).not.toContain('disabled=""');
    expect(createButton(customizer([broken]))).toContain('disabled=""');
  });
});
