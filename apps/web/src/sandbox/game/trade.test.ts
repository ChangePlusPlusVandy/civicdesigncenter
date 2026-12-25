import { describe, expect, it } from "vitest";
import { tradeTarget } from "./trade";

describe("tradeTarget", () => {
  it("keeps the city the student picked", () => {
    expect(tradeTarget([{ id: "red" }, { id: "blue" }], "blue")).toBe("blue");
  });

  it("moves off the student's own city after the teacher moves them there", () => {
    // Picked blue while on green; now on blue, the others are red and green.
    expect(tradeTarget([{ id: "red" }, { id: "green" }], "blue")).toBe("red");
    expect(tradeTarget([], "blue")).toBe("");
  });
});
