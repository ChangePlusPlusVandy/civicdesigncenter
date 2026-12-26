// The gift notice across renders, with its state kept between them.

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Gift } from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import { elementsOf, type HookRunner } from "../test-hooks";
import { GiftNotice } from "./GiftPanel";

const fake = vi.hoisted(() => ({ hooks: null as unknown as HookRunner }));
vi.mock("react", async (importOriginal) => {
  const { hookRunner } = await import("../test-hooks");
  fake.hooks = hookRunner();
  return { ...(await importOriginal<object>()), ...fake.hooks.mocks };
});

const scenario = ScenarioSchema.parse(lc2);
const gift = (from: string, to: string, amount: number): Gift => ({
  round: 1,
  from,
  to,
  resource: "clay",
  amount,
});

afterEach(() => fake.hooks.unmount());

describe("GiftNotice", () => {
  it("RULE-103: tells the recipient city about new gifts, and keeps read or not on the client", () => {
    const before = [gift("blue", "red", 9)];
    const show = (gifts: Gift[]) => {
      const tree = fake.hooks.render(GiftNotice, {
        scenario,
        gifts,
        city: "red",
      });
      return { tree, html: renderToStaticMarkup(tree) };
    };

    // What arrived before the page opened is not news.
    expect(show(before).html).not.toContain("You got");

    // Green gives red 2 clay; red gives pink 1, which red is not told about.
    const later = [...before, gift("green", "red", 2), gift("red", "pink", 1)];
    const { tree, html } = show(later);
    expect(html).toContain("Green City");
    expect(html).toContain("You got 2 clay");
    expect(html).not.toContain("9 clay");
    expect(html).not.toContain("Pink City");
    expect(html).toContain('aria-live="polite"');

    // OK marks them read, which only this page remembers: nothing is sent.
    // The banner's OK button calls its onDismiss (GiftBanner, REQ-025).
    const banner = elementsOf(tree).find((e) => e.props.onDismiss)!;
    banner.props.onDismiss();
    expect(show(later).html).not.toContain("You got");
    const next = [...later, gift("blue", "red", 1)];
    expect(show(next).html).toContain("You got 1 clay");
    expect(show(next).html).not.toContain("2 clay");
  });
});
