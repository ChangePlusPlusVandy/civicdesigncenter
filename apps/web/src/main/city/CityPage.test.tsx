import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createInitialState,
  project,
  reduce,
  type Action,
  type TeamProjection,
} from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import type { Seat } from "../session";
import { useRoom, type RoomConnection } from "../useRoom";
import { CityPage } from "./CityPage";

// The root Vitest config has no "@" alias. The connection and the stored
// seat are stand-ins: these tests cover what the page shows for each state.
vi.mock("@/lib/utils", () => import("../../lib/utils"));
vi.mock("@/components/ui/button", () => import("../../components/ui/button"));
vi.mock("@/components/ui/input", () => import("../../components/ui/input"));
vi.mock("../useRoom", () => ({ useRoom: vi.fn() }));
vi.mock("../session", () => ({
  loadSeat: (): Seat => seat,
  clearSeat: () => {},
}));

const seat: Seat = {
  roomCode: "ABCD",
  participantId: "p1",
  username: "Ada",
  token: "t",
  pin: "4821",
};
const scenario = ScenarioSchema.parse(lc2);
const room = { roomCode: "ABCD", locked: false, counts: {}, players: [] };

function connection(
  part: Partial<RoomConnection<TeamProjection>>,
): RoomConnection<TeamProjection> {
  return {
    live: null,
    connected: true,
    error: null,
    send: async () => ({ ok: false, code: "OFFLINE" }),
    ...part,
  };
}

function live(cityId: string | null) {
  const start = reduce(scenario, createInitialState(scenario, 1), {
    type: "startGame",
    payload: {},
    actor: { kind: "teacher", teacherId: "t" },
    at: 1,
  } as Action);
  if (!start.ok) throw new Error(start.error.message);
  return {
    scenario,
    state: project(scenario, start.state, { kind: "team", cityId }),
    room,
    version: 1,
  };
}

function render(conn: RoomConnection<TeamProjection>, path = "/city/abcd") {
  vi.mocked(useRoom).mockReturnValue(conn);
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="city/:code" element={<CityPage />} />
        <Route path="play/:code" element={<CityPage tradeOnly />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(useRoom).mockReset();
});

describe("CityPage (REQ-003, REQ-105)", () => {
  it("asks a refused player to join again with their name", () => {
    const html = render(connection({ error: "UNAUTHORIZED" }));
    expect(html).toContain("Please join again");
    expect(html).toContain('href="/join?code=ABCD"');
    expect(html).toContain("Ada");
  });

  it("explains a seat taken over by another device or a reset", () => {
    const html = render(connection({ error: "REPLACED" }));
    expect(html).toContain("You&#x27;re not connected here anymore");
    expect(html).toContain('href="/join?code=ABCD"');
  });

  it("says so when the server can't be reached before the first state", () => {
    const opening = render(connection({ connected: false }));
    expect(opening).toContain("Opening your city…");
    expect(opening).not.toContain("can&#x27;t reach");
    const failing = render(connection({ connected: false, error: "INTERNAL" }));
    expect(failing).toContain("We can&#x27;t reach the game yet");
  });

  it("keeps a player without a team waiting, with their PIN", () => {
    const html = render(connection({ live: live(null) }));
    expect(html).toContain("Your teacher will put you in a city soon");
    expect(html).toContain("4821");
  });

  it("shows the whole city, and says when it is offline", () => {
    const html = render(connection({ live: live("red"), connected: false }));
    expect(html).toContain("Red City");
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="City status"');
    expect(html).toContain("You&#x27;re offline.");
    expect(html).not.toContain("Opening your city");
  });

  it("shows only trading in the trade view (REQ-004)", () => {
    const html = render(connection({ live: live("red") }), "/play/ABCD");
    expect(html).toContain("Give to another city");
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain("You&#x27;re offline.");
  });
});
