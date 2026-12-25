import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { placementPreview, type BuildingKind } from "@cs/idle";
import { ZoneEffects, previewTone } from "./ZoneHints";

const next = (kind: BuildingKind, beside: BuildingKind) =>
  placementPreview({ buildings: [{ kind: beside, x: 4, y: 5 }] }, kind, 5, 5);

describe("good and bad spots", () => {
  it("marks industry by industry good and homes by industry bad", () => {
    expect(previewTone(next("clay-pit", "clay-pit"))).toBe("good");
    expect(previewTone(next("farm", "farm"))).toBe("good");
    expect(previewTone(next("house", "copper-mine"))).toBe("bad");
    expect(previewTone(next("farm", "clay-pit"))).toBeNull();
  });

  it("colors less pollution as help in a building's info", () => {
    const html = renderToStaticMarkup(
      <ZoneEffects effects={next("clay-pit", "clay-pit")} />,
    );
    expect(html).toContain("−10% pollution");
    expect(html).not.toContain("bg-warn");
  });
});
