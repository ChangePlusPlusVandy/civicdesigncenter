import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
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
import { GiftList, ProjectorScreen } from "./ProjectorScreen";
import { takeProjectorKey } from "./useProjectorKey";

const scenario = ScenarioSchema.parse(lc2);
const teacher: Actor = { kind: "teacher", teacherId: "t" };
const red: Actor = { kind: "player", participantId: "p", cityId: "red" };

function play(state: GameState, ...actions: Omit<Action, "at">[]): GameState {
  return actions.reduce((s, action) => {
    const result = reduce(scenario, s, { ...action, at: 1 } as Action);
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  }, state);
}

// A key-value store like localStorage.
function storage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    items,
  };
}

function browser(href: string, store = storage()) {
  const url = new URL(href);
  const replaceState = vi.fn();
  vi.stubGlobal("window", {
    location: {
      hash: url.hash,
      pathname: url.pathname,
      search: url.search,
      host: url.host,
    },
    history: { state: null, replaceState },
  });
  vi.stubGlobal("localStorage", store);
  return { replaceState, store };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("takeProjectorKey (REQ-035)", () => {
  it("moves the key from the fragment to storage and the address bar", () => {
    const { replaceState, store } = browser(
      "https://class.example/projector/ABCD?x=1#key=s3cret",
    );
    expect(takeProjectorKey("ABCD")).toBe("s3cret");
    expect(store.items.get("citysettlers:projector:ABCD")).toBe("s3cret");
    expect(replaceState).toHaveBeenCalledWith(null, "", "/projector/ABCD?x=1");
  });

  it("finds the stored key after a refresh", () => {
    const { replaceState } = browser(
      "https://class.example/projector/ABCD",
      storage({ "citysettlers:projector:ABCD": "s3cret" }),
    );
    expect(takeProjectorKey("ABCD")).toBe("s3cret");
    expect(takeProjectorKey("WXYZ")).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("still works when storage is blocked", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    browser("https://class.example/projector/ABCD#key=s3cret");
    vi.stubGlobal("localStorage", blocked);
    expect(takeProjectorKey("ABCD")).toBe("s3cret");
    browser("https://class.example/projector/ABCD");
    vi.stubGlobal("localStorage", blocked);
    expect(takeProjectorKey("ABCD")).toBeNull();
  });
});

describe("ProjectorScreen (REQ-030 – REQ-033)", () => {
  const started = play(createInitialState(scenario, 1), {
    type: "startGame",
    payload: {},
    actor: teacher,
  });
  const lot = started.lots[0]!;
  const state = play(
    started,
    {
      type: "placeBid",
      payload: { lot: lot.id, amount: 2 },
      actor: red,
    },
    {
      type: "giftResource",
      payload: { to: "blue", resource: "food", amount: 3 },
      actor: red,
    },
  );
  const render = () => {
    browser("https://class.example/projector/ABCD");
    return renderToStaticMarkup(
      <ProjectorScreen
        connected
        live={{
          scenario,
          state: project(scenario, state, { kind: "projector" }),
          room: {
            roomCode: "ABCD",
            locked: false,
            counts: { red: 2 },
            players: [],
          },
          version: 3,
        }}
      />,
    );
  };

  it("names the page by its room code and shows every city", () => {
    const html = render();
    expect(html).toMatch(
      /<h1[^>]*><span class="sr-only">Room code <\/span>ABCD<\/h1>/,
    );
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain("class.example/join");
    for (const c of scenario.cities) expect(html).toContain(c.name);
  });

  it("accepts no input (REQ-033)", () => {
    expect(render()).not.toMatch(/<(button|input|select|textarea|a)\b/);
    expect(render()).not.toContain('role="button"');
  });

  it("shows who gave to whom without the amount (REQ-032)", () => {
    const html = render();
    expect(html).toContain(
      '<span aria-hidden="true">🎁</span> Red City gave to Blue City',
    );
    expect(html).not.toContain("gave 3");
  });

  it("lists the gifts there on opening without a wipe (REQ-025)", () => {
    const row = /<li[^>]*><span aria-hidden="true">🎁<\/span> Red City/.exec(
      render(),
    );
    expect(row?.[0]).toBe('<li><span aria-hidden="true">🎁</span> Red City');
  });

  it("wipes in a gift that arrives later, still without amounts", () => {
    const gifts = project(scenario, state, { kind: "projector" }).gifts;
    const more = [
      ...gifts,
      { round: 1, from: "blue", to: "green" },
      { round: 1, from: "green", to: "pink" },
    ];
    const html = renderToStaticMarkup(
      <GiftList scenario={scenario} gifts={more} seen={1} />,
    );
    // Both new rows wipe in, with no --row: a row's delay must not change
    // when a later gift pushes it down, or its wipe starts again.
    for (const text of [
      "Green City gave to Pink City",
      "Blue City gave to Green City",
    ]) {
      expect(html).toContain(
        `<li class="animate-row-reveal"><span aria-hidden="true">🎁</span> ${text}</li>`,
      );
    }
    expect(html).toContain(
      '<li><span aria-hidden="true">🎁</span> Red City gave to Blue City</li>',
    );
    // No amounts: the text has no numbers at all.
    expect(html.replace(/<[^>]*>/g, "")).not.toMatch(/\d/);
  });
});
