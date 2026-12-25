import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import {
  createInitialState,
  project,
  reduce,
  type Action,
  type GameState,
  type TeacherProjection,
} from "@cs/engine";
import { ScenarioSchema, type GameDetails } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import { useRoom, type RoomConnection } from "../useRoom";
import { Console } from "./ConsolePage";

// ConsolePage reads the window size when it loads.
vi.hoisted(() => {
  const media = {
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.window = {
    matchMedia: () => media,
    location: { host: "class.example", origin: "https://class.example" },
  } as unknown as Window & typeof globalThis;
});
// The root Vitest config has no "@" alias. The connection is a stand-in.
vi.mock("@/lib/utils", () => import("../../lib/utils"));
vi.mock("@/lib/api", () => import("../../lib/api"));
vi.mock("@/components/ui/button", () => import("../../components/ui/button"));
vi.mock("@/components/ui/input", () => import("../../components/ui/input"));
vi.mock("../useRoom", () => ({ useRoom: vi.fn() }));

const scenario = ScenarioSchema.parse(lc2);
const game = {
  gameId: 7,
  roomCode: "ABCD",
  projectorKey: "k",
  scenarioName: scenario.name,
} as GameDetails;

function render(part: Partial<RoomConnection<TeacherProjection>>) {
  vi.mocked(useRoom).mockReturnValue({
    live: null,
    connected: false,
    error: null,
    send: async () => ({ ok: false, code: "OFFLINE" }),
    ...part,
  });
  return renderToStaticMarkup(
    <MemoryRouter>
      <Console game={game} />
    </MemoryRouter>,
  );
}

describe("Console (REQ-006, REQ-105)", () => {
  it("says so when the server can't be reached before the first state", () => {
    expect(render({})).toContain("Connecting to the game…");
    expect(render({})).not.toContain("can&#x27;t reach");
    expect(render({ error: "INTERNAL" })).toContain(
      "We can&#x27;t reach the game yet",
    );
  });

  it("sends a signed-out teacher back to sign in", () => {
    expect(render({ error: "UNAUTHORIZED" })).toContain(
      "You&#x27;re signed out",
    );
  });

  const live = (state: GameState) => ({
    scenario,
    state: project(scenario, state, { kind: "teacher" }),
    room: { roomCode: "ABCD", locked: false, counts: {}, players: [] },
    version: 1,
  });

  it("opens the lobby with the room code and the projector link", () => {
    const html = render({
      connected: true,
      live: live(createInitialState(scenario, 1)),
    });
    expect(html).toContain("class.example/join");
    expect(html).toContain('href="/projector/ABCD#key=k"'); // REQ-044
    expect(html).toContain("Connected");
  });

  it("runs a started game with its tabs and next step", () => {
    const started = reduce(scenario, createInitialState(scenario, 1), {
      type: "startGame",
      payload: {},
      actor: { kind: "teacher", teacherId: "t" },
      at: 1,
    } as Action);
    if (!started.ok) throw new Error(started.error.message);
    const html = render({ connected: true, live: live(started.state) });
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain("Close bids");
  });
});
