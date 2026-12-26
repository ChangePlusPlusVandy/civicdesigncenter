import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createGame, project, reduce, type PrivateCity } from "@cs/idle";
import { breakdownFor } from "@/sandbox/game/breakdown";
import { BreakdownPopover, StatBar } from "./StatBreakdown";

function city(): PrivateCity {
  let state = createGame(2);
  const result = reduce(state, { kind: "teacher" }, { type: "start" });
  if (!result.ok) throw new Error(result.error.message);
  state = result.state;
  const mine = project(
    state,
    { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
    1,
    [],
  ).myCity;
  if (!mine) throw new Error("no city");
  return mine;
}

describe("StatBar", () => {
  it("makes every stat a closed disclosure button, big enough to tap", () => {
    const html = renderToStaticMarkup(
      <StatBar city={city()} phase="running" />,
    );
    const buttons = html.match(/<button[^>]*>/g) ?? [];
    // Coins, 4 goods, people, happiness, pollution.
    expect(buttons).toHaveLength(8);
    for (const button of buttons) {
      expect(button).toMatch(/type="button"/);
      expect(button).toMatch(/aria-haspopup="dialog"/);
      expect(button).toMatch(/aria-expanded="false"/);
      // 44 × 44 px at least (min-h-11 min-w-11).
      expect(button).toMatch(/min-h-11/);
      expect(button).toMatch(/min-w-11/);
    }
    expect(html).toMatch(
      /role="group" [^>]*aria-label="Your city&#x27;s stats"/,
    );
    expect(html).toContain("Where it comes from");
    expect(html).not.toMatch(/role="dialog"/);
  });
});

describe("BreakdownPopover", () => {
  it("is a named dialog with a close button and per-source lines", () => {
    const breakdown = breakdownFor("food", city(), "running");
    const html = renderToStaticMarkup(
      <BreakdownPopover id="food" breakdown={breakdown} onClose={() => {}} />,
    );
    expect(html).toMatch(/role="dialog"/);
    expect(html).toMatch(/aria-modal="false"/);
    expect(html).toMatch(/aria-labelledby="food-title"/);
    expect(html).toMatch(/id="food-title"[^>]*>.*Food: where it comes from/);
    expect(html).toMatch(/aria-label="Close"/);
    expect(html).toContain("Town Hall garden");
    expect(html).toContain("Eaten by 4 people");
    expect(html).toContain("Each day");
    // The close button is at least 44 × 44 px (size-11).
    expect(html).toMatch(/size-11/);
  });

  it("offers the City tab from happiness", () => {
    const html = renderToStaticMarkup(
      <BreakdownPopover
        id="happy"
        breakdown={breakdownFor("happiness", city(), "running")}
        onClose={() => {}}
        onShowCity={() => {}}
      />,
    );
    expect(html).toContain("Open the City tab");
    expect(html).toContain("Starting point");
  });
});
