// The closing card across renders, with its state kept between them.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState, project } from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import { PHASE_CARD_MS } from "../phaseCue";
import type { HookRunner } from "../test-hooks";
import { FinaleCard } from "./FinaleCard";

const fake = vi.hoisted(() => ({ hooks: null as unknown as HookRunner }));
vi.mock("react", async (importOriginal) => {
  const { hookRunner } = await import("../test-hooks");
  fake.hooks = hookRunner();
  return { ...(await importOriginal<object>()), ...fake.hooks.mocks };
});

const scenario = ScenarioSchema.parse(lc2);
const state = project(scenario, createInitialState(scenario, 1), {
  kind: "projector",
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
});
afterEach(() => {
  fake.hooks.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("FinaleCard (REQ-038)", () => {
  it("waits for the title card, then rises in", () => {
    const classes = () =>
      fake.hooks
        .render(FinaleCard, { scenario, state, rise: true })
        .props.className.split(" ");
    expect(classes()).toContain("invisible");
    vi.advanceTimersByTime(PHASE_CARD_MS - 1);
    expect(classes()).toContain("invisible");
    vi.advanceTimersByTime(1);
    expect(classes()).not.toContain("invisible");
    expect(classes()).toContain("animate-finale-in");
  });
});
