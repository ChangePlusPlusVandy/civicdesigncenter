import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  createInitialState,
  project,
  type LotResult,
  type TeacherProjection,
} from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../../scenarios/lc2-default.json";
import { AuctionTab } from "./AuctionTab";

const scenario = ScenarioSchema.parse(lc2);
const lot = { buildingType: "farm", resource: "lumber" } as const;

const start = project(scenario, createInitialState(scenario, 1), {
  kind: "teacher",
});
const rich = Object.fromEntries(
  Object.entries(start.cities).map(([id, c]) => [
    id,
    { ...c, resources: { ...c.resources, lumber: 5000 } },
  ]),
);

function render(over: Partial<TeacherProjection>) {
  const html = renderToStaticMarkup(
    <AuctionTab
      live={{
        scenario,
        state: { ...start, ...over },
        room: { roomCode: "ABCD", locked: false, counts: {}, players: [] },
        version: 1,
      }}
      act={async () => ({ ok: true, version: 1 })}
      hideBids={false}
      onHideBids={() => {}}
    />,
  );
  return html.replace(/<[^>]+>/g, "");
}

// REQ-101: a teacher can set stocks in the thousands (RULE-132).
describe("AuctionTab", () => {
  it("separates the thousands in the bids", () => {
    const text = render({
      phase: "auction",
      lots: [{ ...lot, id: "1" }],
      cities: rich,
      bids: { "1": { red: 1250, blue: 1250 } },
    });
    expect(text).toContain("Red City 1,250ties");
  });

  it("separates the thousands in the results", () => {
    const lotResults: LotResult[] = [
      { ...lot, id: "1", result: "won", city: "red", amount: 2400 },
      {
        ...lot,
        id: "2",
        result: "tie",
        tiedCities: ["red", "blue"],
        cost: 1100,
      },
    ];
    const text = render({ phase: "build", lotResults });
    expect(text).toContain("Red City won it for 2,400 lumber");
    expect(text).toContain("Each paid 1,100 lumber");
  });
});
