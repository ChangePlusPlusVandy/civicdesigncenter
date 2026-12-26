import { describe, expect, it } from "vitest";
import type { LotResult } from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../scenarios/lc2-default.json";
import { phaseCardText, phaseChanged, phaseSound, wonNames } from "./phaseCue";

// REQ-038: a title card when the phase changes.
describe("phaseChanged", () => {
  it("shows a card when the phase changes while the page is open", () => {
    expect(phaseChanged("auction", "build")).toBe(true);
    expect(phaseChanged("resolve", "ended")).toBe(true);
  });

  it("stays quiet on the first state, for the same phase and for the lobby", () => {
    expect(phaseChanged(null, "auction")).toBe(false);
    expect(phaseChanged("build", "build")).toBe(false);
    expect(phaseChanged("ended", "lobby")).toBe(false);
  });
});

// REQ-038: the projector plays a short sting with each card.
describe("phaseSound", () => {
  it("picks a sting for each new phase", () => {
    expect(phaseSound("lobby", "auction")).toBe("bell");
    expect(phaseSound("resolve", "auction")).toBe("bell");
    expect(phaseSound("auction", "build")).toBe("build");
    expect(phaseSound("build", "resolve")).toBe("season");
    expect(phaseSound("resolve", "ended")).toBe("finale");
  });

  it("is silent whenever no card shows", () => {
    expect(phaseSound(null, "auction")).toBeNull();
    expect(phaseSound(null, "ended")).toBeNull();
    expect(phaseSound("build", "build")).toBeNull();
    expect(phaseSound("ended", "lobby")).toBeNull();
  });
});

describe("phaseCardText", () => {
  it("names the round, the phase and what to do", () => {
    expect(
      phaseCardText({ phase: "auction", round: 2, endReason: null }),
    ).toEqual({
      eyebrow: "Round 2",
      title: "Auction",
      line: "Bid on buildings. The highest bid wins. Other teams can't see yours.",
    });
  });

  it("closes the game, saying why when nature ran out", () => {
    const end = phaseCardText({
      phase: "ended",
      round: 6,
      endReason: "resources_exhausted",
    });
    expect(end.eyebrow).toBe("The end");
    expect(end.title).toBe("Game over");
    expect(end.line).toMatch(/Nature has nothing left/);
  });
});

// REQ-028, REQ-038: a team's build card names the lots it won.
describe("the build card on a team's page", () => {
  const build = { phase: "build" as const, round: 1, endReason: null };

  it("names what the team won", () => {
    expect(phaseCardText(build, { won: ["Factory"] }).line).toBe(
      "You won the Factory. Place it on your map.",
    );
    expect(phaseCardText(build, { won: ["Factory", "Farm"] }).line).toBe(
      "You won the Factory and the Farm. Place them on your map.",
    );
    expect(
      phaseCardText(build, { won: ["Mill", "Farm", "Mill", "Mine"] }).line,
    ).toBe(
      "You won the Mill ×2, the Farm and the Mine. Place them on your map.",
    );
  });

  it("is gentle when the team won nothing", () => {
    expect(phaseCardText(build, { won: [] }).line).toBe(
      "No new buildings this round. Switch on the ones you want to run.",
    );
  });

  it("points to the storage when buildings wait there", () => {
    expect(phaseCardText(build, { won: [], stored: true }).line).toBe(
      "No new buildings this round. Place the ones in storage, then switch on the ones you want to run.",
    );
  });

  it("asks for nothing the trade view cannot do (REQ-004)", () => {
    const line = (won: string[]) =>
      phaseCardText(build, { won, stored: true, tradeOnly: true }).line;
    expect(line(["Farm", "Mine"])).toBe(
      "You won the Farm and the Mine. Your team can place them in the city view.",
    );
    expect(line([])).toBe("No new buildings this round.");
  });

  it("keeps the usual line for the projector and other phases", () => {
    expect(phaseCardText(build).line).toBe(
      "Place your buildings, then switch on the ones you want to run.",
    );
    expect(
      phaseCardText({ ...build, phase: "resolve" }, { won: ["Factory"] }).line,
    ).toBe("See what your buildings made and how nature changed.");
  });

  it("takes only the team's own wins, in lot order", () => {
    const scenario = ScenarioSchema.parse(lc2);
    const [a, b] = scenario.buildings;
    const results: LotResult[] = [
      {
        id: "1",
        buildingType: b!.id,
        resource: "r",
        result: "won",
        city: "red",
        amount: 3,
      },
      {
        id: "2",
        buildingType: a!.id,
        resource: "r",
        result: "won",
        city: "blue",
        amount: 2,
      },
      {
        id: "3",
        buildingType: a!.id,
        resource: "r",
        result: "tie",
        tiedCities: ["red", "blue"],
        cost: 1,
      },
      {
        id: "4",
        buildingType: a!.id,
        resource: "r",
        result: "won",
        city: "red",
        amount: 1,
      },
    ];
    expect(wonNames(scenario, results, "red")).toEqual([b!.name, a!.name]);
    expect(wonNames(scenario, results, "green")).toEqual([]);
  });
});
