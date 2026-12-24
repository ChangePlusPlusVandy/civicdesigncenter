import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BuildingState } from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../scenarios/lc2-default.json";
import { MapView } from "./MapView";

// #95: the two ways the map is drawn, on LC2's 16×16 map.
const scenario = ScenarioSchema.parse(lc2);
const red = scenario.cities.find((c) => c.id === "red")!;
const farm = (id: string, running: boolean, x: number): BuildingState => ({
  id,
  type: "farm",
  city: "red",
  cell: { x, y: red.plot.y },
  running,
});
const buildings = [
  farm("b1", true, red.plot.x),
  farm("b2", false, red.plot.x + 1),
];
const count = (html: string, part: string) => html.split(part).length - 1;

describe("MapView", () => {
  it("draws the whole world with every city's name (REQ-030)", () => {
    const html = renderToStaticMarkup(
      <MapView {...{ scenario, buildings }} showCityNames />,
    );
    expect(html).toContain('viewBox="-0.05 -0.05 16.1 16.1"');
    for (const c of scenario.cities) {
      expect(html).toContain(`>${c.name}</text>`);
      expect(html).toContain(`stroke="${c.color}"`);
    }
    expect(count(html, ">🌾</text>")).toBe(2);
    expect(count(html, "<circle")).toBe(1); // only the running one
    expect(html).not.toContain('role="button"'); // REQ-033
  });

  it("draws only the city's view, every tile a named button (REQ-020)", () => {
    const { view } = red;
    const html = renderToStaticMarkup(
      <MapView {...{ scenario, buildings, view }} onCell={() => {}} />,
    );
    expect(count(html, 'role="button"')).toBe(view.width * view.height);
    expect(count(html, 'aria-label="Row ')).toBe(view.width * view.height);
    expect(count(html, 'tabindex="0"')).toBe(1); // REQ-106: one Tab stop
    expect(html).toContain("Farm, on");
    expect(html).toContain("Farm, off");
  });
});
