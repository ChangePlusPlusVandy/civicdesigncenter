import { describe, expect, it } from "vitest";
import { phaseCardText, phaseChanged, phaseSound } from "./phaseCue";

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
