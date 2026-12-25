import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  createInitialState,
  project,
  type LotResult,
  type TeamProjection,
} from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import { LotResults } from "./LotResults";

const scenario = ScenarioSchema.parse(lc2);

function render(lotResults: LotResult[]) {
  const state: TeamProjection = {
    ...project(scenario, createInitialState(scenario, 1), {
      kind: "team",
      cityId: "red",
    }),
    lotResults,
  };
  const room = { roomCode: "ABCD", locked: false, counts: {}, players: [] };
  return renderToStaticMarkup(
    <LotResults live={{ scenario, state, room, version: 1 }} />,
  );
}

const lot = { resource: "lumber" } as const;

// REQ-028: every lot's result, with the team's own wins marked.
describe("LotResults", () => {
  it("marks only the team's own wins as Yours", () => {
    const html = render([
      {
        ...lot,
        id: "1",
        buildingType: "farm",
        result: "won",
        city: "red",
        amount: 4,
      },
      {
        ...lot,
        id: "2",
        buildingType: "farm",
        result: "won",
        city: "blue",
        amount: 5,
      },
      {
        ...lot,
        id: "3",
        buildingType: "farm",
        result: "tie",
        tiedCities: ["red", "blue"],
        cost: 1,
      },
      { ...lot, id: "4", buildingType: "farm", result: "no_bids" },
    ]);
    expect(html.match(/>Yours</g)).toHaveLength(1);
    expect(html).toContain("You won it for 4 lumber");
    expect(html).toContain("Blue City won it for 5 lumber");
    expect(html).toContain("Tie: you and Blue City");
    expect(html).toContain("No bids");
  });

  it("marks nothing for a team that won nothing", () => {
    const html = render([
      {
        ...lot,
        id: "1",
        buildingType: "farm",
        result: "won",
        city: "blue",
        amount: 5,
      },
    ]);
    expect(html).not.toContain("Yours");
    expect(html).toContain("Blue City won it");
  });
});
