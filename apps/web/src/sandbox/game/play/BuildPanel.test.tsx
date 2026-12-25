import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createGame, getMap, project } from "@cs/idle";
import { SpotPicker } from "./BuildPanel";

vi.mock(
  "@/components/ui/button",
  () => import("../../../components/ui/button"),
);

describe("SpotPicker", () => {
  it("keeps closed spots pressable but out of the Tab order (REQ-106)", () => {
    const game = project(
      createGame(2),
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      [],
    );
    if (!game.myCity) throw new Error("no city");
    const html = renderToStaticMarkup(
      <SpotPicker
        map={getMap(game.mapId)}
        city={game.myCity}
        kind="farm"
        onPlace={() => {}}
      />,
    );
    const spots = html.match(/<button[^>]*>/g) ?? [];
    const open = spots.filter((spot) => spot.includes('aria-label="Build'));
    const closed = spots.filter((spot) => !open.includes(spot));
    expect(open.length).toBeGreaterThan(0);
    expect(open.length + closed.length).toBe(16);
    expect(closed.length).toBeGreaterThan(0);
    for (const spot of open) expect(spot).not.toContain("tabindex");
    for (const spot of closed) {
      expect(spot).toContain('tabindex="-1"');
      expect(spot).toContain('aria-disabled="true"');
      expect(spot).not.toContain(" disabled");
    }
  });
});
