import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Gift } from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import { GiftBanner, GiftNotice } from "./GiftPanel";

const scenario = ScenarioSchema.parse(lc2);
const gift = (from: string, amount: number): Gift => ({
  round: 1,
  from,
  to: "red",
  resource: "clay",
  amount,
});

describe("GiftNotice (REQ-025)", () => {
  it("drops in a banner headed by each city that gave", () => {
    const html = renderToStaticMarkup(
      <GiftBanner
        scenario={scenario}
        arrived={[gift("blue", 2), gift("green", 1), gift("blue", 2400)]}
        onDismiss={() => {}}
      />,
    );
    expect(html).toMatch(/^<div class="animate-gift-in /);
    const headings = [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map(
      (m) => m[1],
    );
    expect(headings).toEqual([
      '<span aria-hidden="true">🎁</span> Gift from Blue City',
      '<span aria-hidden="true">🎁</span> Gift from Green City',
    ]);
    // Read out on its own, each gift says who gave it.
    const from = '<span class="sr-only"> from Blue City</span>.';
    expect(html).toContain(
      `<li>You got 2 clay${from}</li><li>You got 2,400 clay${from}</li>`,
    );
    expect(html).toContain(">OK</button>");
  });

  it("shows nothing until a gift arrives", () => {
    expect(
      renderToStaticMarkup(
        <GiftBanner scenario={scenario} arrived={[]} onDismiss={() => {}} />,
      ),
    ).toBe("");
  });

  it("keeps one live region and leaves out gifts there on first render", () => {
    const html = renderToStaticMarkup(
      <GiftNotice scenario={scenario} gifts={[gift("blue", 2)]} city="red" />,
    );
    expect(html).toBe('<div aria-live="polite" class="empty:sr-only"></div>');
  });
});

describe("gift motion", () => {
  const css = readFileSync(new URL("../../index.css", import.meta.url), "utf8");
  const block = (start: string) =>
    css.slice(css.indexOf(start), css.indexOf("\n}\n", css.indexOf(start)));

  it("moves gifts without fading their text", () => {
    expect(block("@keyframes gift-in")).not.toContain("opacity");
    expect(block("@keyframes row-reveal")).not.toContain("opacity");
  });

  it("holds still with reduced motion", () => {
    const reduced = block("@media (prefers-reduced-motion: reduce)");
    expect(reduced).toContain(".animate-gift-in");
    expect(reduced).toContain(".animate-row-reveal");
  });
});
