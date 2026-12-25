import { describe, expect, it } from "vitest";
import {
  lowerQuality,
  pickQuality,
  QUALITIES,
  QUALITY_SETTINGS,
} from "./quality";

const laptop = { cores: 8, memory: 8, dpr: 2, width: 900 };

describe("pickQuality", () => {
  it("gives a school Chromebook the low tier", () => {
    expect(pickQuality({ cores: 4, memory: 4, dpr: 1, width: 768 })).toBe(
      "low",
    );
  });

  it("drops to low for any one weak hint", () => {
    expect(pickQuality({ ...laptop, cores: 2 })).toBe("low");
    expect(pickQuality({ ...laptop, memory: 2 })).toBe("low");
    expect(pickQuality({ ...laptop, width: 700 })).toBe("low");
    expect(pickQuality({ ...laptop, saveData: true })).toBe("low");
  });

  it("gives a strong laptop the high tier", () => {
    expect(pickQuality(laptop)).toBe("high");
    // Safari and Firefox don't report memory.
    expect(pickQuality({ ...laptop, memory: undefined })).toBe("high");
  });

  it("keeps mid-range and unknown devices on medium", () => {
    expect(pickQuality({ cores: 6, memory: 8, dpr: 1, width: 1080 })).toBe(
      "medium",
    );
    expect(pickQuality({})).toBe("medium");
    // A very dense panel costs too much to fill with the high look.
    expect(pickQuality({ ...laptop, dpr: 3 })).toBe("medium");
  });

  it("lets reduced motion, which draws only on change, use the high look", () => {
    expect(
      pickQuality({ cores: 6, memory: 8, width: 1080, reducedMotion: true }),
    ).toBe("high");
    expect(pickQuality({ cores: 4, reducedMotion: true })).toBe("low");
  });
});

describe("quality settings", () => {
  it("steps down one tier at a time and stops at low", () => {
    expect(lowerQuality("high")).toBe("medium");
    expect(lowerQuality("medium")).toBe("low");
    expect(lowerQuality("low")).toBe("low");
  });

  it("costs more at each tier and runs no post-processing on low", () => {
    expect(QUALITY_SETTINGS.low.ambientOcclusion).toBe(false);
    expect(QUALITY_SETTINGS.low.bloom).toBe(false);
    for (const [a, b] of [
      ["low", "medium"],
      ["medium", "high"],
    ] as const) {
      expect(QUALITY_SETTINGS[a].dpr[1]).toBeLessThanOrEqual(
        QUALITY_SETTINGS[b].dpr[1],
      );
      expect(QUALITY_SETTINGS[a].shadowMapSize).toBeLessThan(
        QUALITY_SETTINGS[b].shadowMapSize,
      );
    }
    expect(QUALITIES).toEqual(["low", "medium", "high"]);
  });
});

// iPadOS Safari reports its cores (8 on recent iPads, fewer on older ones)
// and no deviceMemory; its screen's short side is 744 to 1032 CSS px.
describe("iPads", () => {
  it("gives a recent full-size iPad the high tier, capped at DPR 2", () => {
    const tier = pickQuality({ cores: 8, dpr: 2, width: 810 });
    expect(tier).toBe("high");
    expect(QUALITY_SETTINGS[tier].dpr[1]).toBe(2);
    // The tier watch can step it down twice if it can't keep up.
    expect(lowerQuality(tier)).toBe("medium");
    expect(lowerQuality(lowerQuality(tier))).toBe("low");
    expect(QUALITY_SETTINGS.medium.dpr[1]).toBe(1.25);
    expect(QUALITY_SETTINGS.low.dpr[1]).toBe(1);
  });

  it("gives an older iPad or an iPad mini the low tier", () => {
    expect(pickQuality({ cores: 4, dpr: 2, width: 810 })).toBe("low");
    expect(pickQuality({ cores: 8, dpr: 2, width: 744 })).toBe("low");
  });
});
