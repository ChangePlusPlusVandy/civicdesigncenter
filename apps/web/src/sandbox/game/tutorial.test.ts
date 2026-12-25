import { afterEach, describe, expect, it, vi } from "vitest";
import { STEPS, savedStep, saveStep } from "./tutorial";

// A browser's storage, holding `saved` for player p1.
function storage(saved?: string) {
  const items = new Map<string, string>();
  if (saved !== undefined) items.set("citysettlers:tutorial:p1", saved);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
  });
  return items;
}

afterEach(() => vi.unstubAllGlobals());

describe("the tutorial step kept for a reload", () => {
  it("comes back for the same player only", () => {
    storage();
    saveStep("p1", 3);
    expect(savedStep("p1")).toBe(3);
    expect(savedStep("p2")).toBe(0);
  });

  it("stays finished, in the form earlier versions saved", () => {
    const items = storage("done");
    expect(savedStep("p1")).toBe(STEPS.length);
    items.clear();
    saveStep("p1", STEPS.length);
    expect(items.get("citysettlers:tutorial:p1")).toBe("done");
  });

  it("starts over from anything that isn't a step", () => {
    for (const junk of ["", "-1", "1.5", "NaN", "{}"]) {
      storage(junk);
      expect(savedStep("p1")).toBe(0);
    }
    storage("99");
    expect(savedStep("p1")).toBe(STEPS.length);
  });

  it("starts over when storage is blocked", () => {
    const blocked = () => {
      throw new Error("SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    expect(() => saveStep("p1", 2)).not.toThrow();
    expect(savedStep("p1")).toBe(0);
  });
});
