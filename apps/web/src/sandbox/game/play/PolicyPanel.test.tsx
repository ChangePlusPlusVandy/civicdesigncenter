import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  createGame,
  project,
  type CityPolicyId,
  type CityState,
} from "@cs/idle";
import { refusalTone } from "../format";
import { CityPanel } from "./CityPanels";

vi.mock(
  "@/components/ui/button",
  () => import("../../../components/ui/button"),
);

// Green City's City tab with two mines switched on (one has no workers).
function cityTab(coins: number, cityPolicies: CityPolicyId[]): string {
  const state = createGame(2);
  const green = state.cities.green as CityState;
  const mine = (id: string, x: number, status: "ok" | "no-workers") => ({
    id,
    kind: "copper-mine" as const,
    x,
    y: 0,
    level: 1,
    running: true,
    status,
    lastOutput: {},
  });
  const game = project(
    {
      ...state,
      phase: "running",
      cities: {
        ...state.cities,
        green: {
          ...green,
          coins,
          cityPolicies,
          buildings: [
            ...green.buildings,
            mine("m1", 11, "ok"),
            mine("m2", 12, "no-workers"),
          ],
        },
      },
    },
    { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
    1,
    [],
  );
  if (!game.myCity) throw new Error("no city");
  return renderToStaticMarkup(
    <CityPanel
      game={game}
      city={game.myCity}
      events={[]}
      run={async () => true}
    />,
  );
}

describe("the City tab's policies", () => {
  it("come after the reasons people are happy or not", () => {
    const html = cityTab(10, []);
    const why = html.indexOf("Why people feel");
    expect(why).toBeGreaterThan(-1);
    expect(html.indexOf("Your city&#x27;s policies")).toBeGreaterThan(why);
  });

  it("say what the subsidy costs, would cost, or that it can't be paid", () => {
    expect(cityTab(10, [])).toContain("Would cost 0.5 coins a day right now.");
    const on = cityTab(10, ["renewable-subsidy"]);
    expect(on).toContain("Today: 0.5 coins a day.");
    expect(cityTab(0.4, ["renewable-subsidy"])).toContain(
      "pay today&#x27;s 0.5 coins, so it isn&#x27;t working.",
    );
  });

  it("are switches with a fixed name, big enough to tap", () => {
    const html = cityTab(10, ["low-taxes"]);
    const toggles = html.match(/<button[^>]*role="switch"[^>]*>/g) ?? [];
    expect(toggles).toHaveLength(5);
    for (const toggle of toggles) expect(toggle).toContain("min-h-11");
    const low = toggles.find((t) => t.includes('aria-label="Low taxes"'));
    expect(low).toContain('aria-checked="true"');
  });
});

describe("refusalTone", () => {
  it("isn't an error when a teammate already did it", () => {
    expect(refusalTone("ALREADY_DONE")).toBe("info");
    expect(refusalTone("CANT_AFFORD")).toBe("bad");
  });
});
