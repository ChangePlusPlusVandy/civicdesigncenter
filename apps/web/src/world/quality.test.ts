import { afterEach, describe, expect, it, vi } from "vitest";
import {
  lowerQuality,
  pickQuality,
  QUALITIES,
  QUALITY_SETTINGS,
  rememberLowered,
  startingQuality,
} from "./quality";

const NVIDIA = "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11, D3D11)";
const laptop = { cores: 8, memory: 8, dpr: 2, width: 900, gpu: NVIDIA };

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

  it("goes by the graphics chip, not the core count", () => {
    // 8-core ARM Chromebooks and drawing on the CPU.
    for (const gpu of [
      "ANGLE (ARM, Mali-G57 MC2, OpenGL ES 3.2)",
      "Adreno (TM) 618",
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)",
    ])
      expect(pickQuality({ ...laptop, gpu })).toBe("low");
    // Integrated graphics, an iPad, and no name at all.
    for (const gpu of ["Intel(R) UHD Graphics 620", "Apple GPU", undefined])
      expect(pickQuality({ ...laptop, gpu })).toBe("medium");
  });

  it("gives a strong laptop the high tier", () => {
    expect(pickQuality(laptop)).toBe("high");
    expect(pickQuality({ ...laptop, gpu: "ANGLE (Apple, Apple M2)" })).toBe(
      "high",
    );
    // Safari and Firefox don't report memory.
    expect(pickQuality({ ...laptop, memory: undefined })).toBe("high");
  });

  it("keeps mid-range and unknown devices on medium", () => {
    expect(pickQuality({ ...laptop, cores: 6 })).toBe("medium");
    expect(pickQuality({})).toBe("medium");
    // A very dense panel costs too much to fill with the high look.
    expect(pickQuality({ ...laptop, dpr: 3 })).toBe("medium");
  });
});

describe("a tier dropped earlier in this tab", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubStorage() {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
  }

  it("is where the next map starts, and never raises the pick", () => {
    stubStorage();
    expect(startingQuality(laptop)).toBe("high");
    rememberLowered("medium");
    expect(startingQuality(laptop)).toBe("medium");
    expect(startingQuality({ ...laptop, cores: 4 })).toBe("low");
    rememberLowered("low");
    expect(startingQuality(laptop)).toBe("low");
  });

  it("is forgotten without breaking the map when storage is blocked", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("sessionStorage", { getItem: blocked, setItem: blocked });
    rememberLowered("low");
    expect(startingQuality(laptop)).toBe("high");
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

// iPadOS Safari calls every chip "Apple GPU" and reports no deviceMemory; its
// screen's short side is 744 to 1032 CSS px.
describe("iPads", () => {
  const ipad = { cores: 8, dpr: 2, width: 810, gpu: "Apple GPU" };

  it("starts a full-size iPad on medium, one step above low", () => {
    const tier = pickQuality(ipad);
    expect(tier).toBe("medium");
    expect(QUALITY_SETTINGS[tier].dpr[1]).toBe(1.25);
    expect(QUALITY_SETTINGS[tier].shadowMapSize).toBe(2048);
    expect(lowerQuality(tier)).toBe("low");
  });

  it("gives an older iPad or an iPad mini the low tier", () => {
    expect(pickQuality({ ...ipad, cores: 4 })).toBe("low");
    expect(pickQuality({ ...ipad, width: 744 })).toBe("low");
  });
});
