import { describe, expect, it } from "vitest";
import { chooseBackdrop, type BackdropHints } from "./backdropMode";

const APPLE = "ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro)";
const fast: BackdropHints = {
  reducedMotion: false,
  webgl: true,
  caveat: false,
  gpu: APPLE,
  quality: "medium",
};

describe("chooseBackdrop", () => {
  it("draws live on a device with real graphics", () => {
    expect(chooseBackdrop(fast)).toBe("live");
    expect(chooseBackdrop({ ...fast, quality: "high" })).toBe("live");
  });

  it("shows the picture where WebGL runs on the CPU", () => {
    for (const gpu of [
      // Chrome on a Chromebook whose graphics Chrome blocks, and headless.
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
      "Google SwiftShader",
      // Linux without a graphics driver.
      "llvmpipe (LLVM 15.0.7, 256 bits)",
      "softpipe",
      // Windows without a graphics driver.
      "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)",
      "Software Rasterizer",
    ]) {
      expect(chooseBackdrop({ ...fast, gpu })).toBe("still");
    }
  });

  it("shows the picture when the browser warns WebGL would be slow", () => {
    expect(chooseBackdrop({ ...fast, caveat: true })).toBe("still");
  });

  it("shows the picture without WebGL", () => {
    expect(chooseBackdrop({ ...fast, webgl: false, gpu: undefined })).toBe(
      "still",
    );
  });

  it("shows the picture on the low tier", () => {
    expect(chooseBackdrop({ ...fast, quality: "low" })).toBe("still");
  });

  it("shows the picture with reduced motion", () => {
    expect(chooseBackdrop({ ...fast, reducedMotion: true })).toBe("still");
  });

  it("goes by the tier when the browser hides the renderer's name", () => {
    expect(chooseBackdrop({ ...fast, gpu: undefined })).toBe("live");
    expect(chooseBackdrop({ ...fast, gpu: undefined, quality: "low" })).toBe(
      "still",
    );
  });

  it("lets the address force either", () => {
    expect(chooseBackdrop({ ...fast, forced: "still" })).toBe("still");
    expect(
      chooseBackdrop({
        ...fast,
        forced: "live",
        reducedMotion: true,
        gpu: "Google SwiftShader",
      }),
    ).toBe("live");
  });
});
