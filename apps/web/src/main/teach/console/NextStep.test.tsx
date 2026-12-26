// The next-step button says why it is off while the game is paused, as text
// that shows on a touch screen, not only as a hover title (REQ-042, REQ-101).

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  createInitialState,
  project,
  reduce,
  type Action,
  type GameState,
} from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../../scenarios/lc2-default.json";
import { NextStep } from "./NextStep";

const scenario = ScenarioSchema.parse(lc2);

function run(state: GameState, type: Action["type"]): GameState {
  const result = reduce(scenario, state, {
    type,
    payload: {},
    actor: { kind: "teacher", teacherId: "t" },
    at: 1,
  } as Action);
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}

const render = (state: GameState) =>
  renderToStaticMarkup(
    <NextStep
      connected
      act={async () => ({ ok: true, version: 1 })}
      live={{
        scenario,
        state: project(scenario, state, { kind: "teacher" }),
        room: { roomCode: "ABCD", locked: false, counts: {}, players: [] },
        version: 1,
      }}
    />,
  );

describe("NextStep", () => {
  const started = run(createInitialState(scenario, 1), "startGame");

  it("REQ-042: while paused, the button is off and visible text says why", () => {
    const html = render(run(started, "pauseGame"));
    const button = /<button[^>]*>Close bids<\/button>/.exec(html)?.[0];
    expect(button).toContain("disabled");
    expect(button).not.toContain("title=");
    const id = /aria-describedby="([^"]+)"/.exec(button!)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain("Resume the game first.");
  });

  it("shows no hint while the game runs", () => {
    const html = render(started);
    expect(html).not.toContain("Resume the game first");
    expect(html).not.toContain("aria-describedby");
  });
});
