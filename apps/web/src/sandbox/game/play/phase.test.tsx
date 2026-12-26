import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  createGame,
  project,
  reduce,
  type IdleState,
  type Intent,
  type Projection,
} from "@cs/idle";
import { BuildPanel } from "./BuildPanel";
import { LandPanel } from "./LandPanel";
import { ProjectsPanel } from "./ProjectsPanel";
import { ResearchPanel } from "./ResearchPanel";

vi.mock(
  "@/components/ui/button",
  () => import("../../../components/ui/button"),
);

const run = async () => true;

// A green city big and rich enough for research, projects and land, as its
// player sees the game in each phase.
function views(): Record<"running" | "paused" | "meeting", Projection> {
  let state: IdleState = createGame(2);
  const step = (intent: Intent) => {
    const result = reduce(state, { kind: "teacher" }, intent);
    if (!result.ok) throw new Error(result.error.message);
    state = result.state;
  };
  step({ type: "start" });
  const green = state.cities.green;
  if (!green) throw new Error("no green city");
  state = {
    ...state,
    cities: {
      ...state.cities,
      green: {
        ...green,
        population: 12,
        coins: 1000,
        goods: { food: 100, wood: 100, clay: 100, copper: 20 },
      },
    },
  };
  const see = () =>
    project(
      state,
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      [],
    );
  const running = see();
  step({ type: "pause" });
  const paused = see();
  step({ type: "resume" });
  step({ type: "startMeeting", payload: { policyIds: ["park-fund"] } });
  return { running, paused, meeting: see() };
}

function panels(game: Projection): string {
  const city = game.myCity;
  if (!city) throw new Error("no city");
  const live = game.phase === "running";
  return renderToStaticMarkup(
    <>
      <LandPanel city={city} live={live} run={run} />
      <BuildPanel city={city} live={live} placing={null} onPick={() => {}} />
      <ResearchPanel game={game} city={city} run={run} />
      <ProjectsPanel game={game} city={city} run={run} />
    </>,
  );
}

// Every <button> in the markup, with whether it's disabled.
function buttons(html: string): { text: string; disabled: boolean }[] {
  return [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map(
    ([, attributes = "", inner = ""]) => ({
      text: inner.replace(/<[^>]+>/g, "").trim(),
      disabled: /\sdisabled(=""|\s|$)/.test(attributes),
    }),
  );
}

describe("city actions outside a running game", () => {
  it("are offered while the game runs", () => {
    const found = buttons(panels(views().running));
    for (const label of ["Open it now", "Farm", "Study for", "Give"])
      expect(
        found.some((b) => b.text.includes(label) && !b.disabled),
        label,
      ).toBe(true);
  });

  // The server refuses every one of them with WRONG_PHASE (PLAYER_INTENTS
  // in rules.ts), so the panels don't let a student try.
  it.each(["paused", "meeting"] as const)(
    "are all disabled when %s",
    (phase) => {
      const enabled = buttons(panels(views()[phase])).filter(
        (b) => !b.disabled,
      );
      expect(enabled).toEqual([]);
    },
  );
});
