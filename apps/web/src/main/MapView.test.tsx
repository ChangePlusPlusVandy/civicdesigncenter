import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BuildingState } from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../scenarios/lc2-default.json";
import { PUFF_COUNT, landingIds, useLandingIds } from "./landing";
import { MapView } from "./MapView";

// A static render is only ever a first draw. To draw the map as it looks
// once a building has gone up since then, a test swaps in a known set.
vi.mock("./landing", async (importOriginal) => {
  const real = await importOriginal<typeof import("./landing")>();
  return { ...real, useLandingIds: vi.fn(real.useLandingIds) };
});

// The two ways the map is drawn, on LC2's 16×16 map.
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
  afterEach(() => {
    vi.mocked(useLandingIds).mockClear();
  });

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

  it("draws buildings there on the first draw without a landing", () => {
    const html = renderToStaticMarkup(<MapView {...{ scenario, buildings }} />);
    expect(useLandingIds).toHaveBeenCalledWith(["b1", "b2"]);
    expect(html).not.toContain("animate-building-pop");
    expect(html).not.toContain("animate-dust-puff");
  });

  it("pops and puffs dust only for a building placed since (REQ-039)", () => {
    vi.mocked(useLandingIds).mockImplementationOnce((ids) =>
      landingIds(new Set(["b1"]), ids),
    );
    const html = renderToStaticMarkup(
      <MapView
        {...{ scenario, buildings, view: red.view }}
        onCell={() => {}}
      />,
    );
    expect(count(html, 'class="animate-building-pop"')).toBe(1);
    const b2 = `translate(${red.plot.x + 1} ${red.plot.y})`;
    expect(html).toContain(
      `transform="${b2}" opacity="0.55"><g class="animate-building-pop">`,
    );
    // The dust is decorative: hidden from screen readers, no extra stops.
    expect(count(html, 'class="animate-dust-puff"')).toBe(PUFF_COUNT);
    expect(html).toContain(
      `transform="translate(${red.plot.x + 1.5} ${red.plot.y + 0.5})" aria-hidden="true" pointer-events="none"`,
    );
    expect(count(html, 'tabindex="0"')).toBe(1);
  });
});
