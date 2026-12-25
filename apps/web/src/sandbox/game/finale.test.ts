import { describe, expect, it } from "vitest";
import type { Leaderboard, PublicCity } from "@cs/idle";
import { finaleLines, finaleTitle } from "./finale";

const city = (id: string, name: string) =>
  ({ id, name, color: "#000" }) as PublicCity;
const cities = [city("red", "Red City"), city("blue", "Blue City")];
const board = (title: string, ranking: [string, number][]): Leaderboard =>
  ({
    id: title.toLowerCase(),
    title,
    ranking: ranking.map(([cityId, value]) => ({ cityId, value })),
  }) as Leaderboard;

describe("finaleLines", () => {
  it("names the city at the top of each board", () => {
    const lines = finaleLines(
      [
        board("Biggest", [
          ["red", 12],
          ["blue", 9],
        ]),
      ],
      cities,
    );
    expect(lines).toEqual([
      {
        title: "Biggest",
        winners: [{ id: "red", name: "Red City", color: "#000" }],
      },
    ]);
  });

  it("names every city that shares first place", () => {
    const [line] = finaleLines(
      [
        board("Happiest", [
          ["red", 60],
          ["blue", 60],
        ]),
      ],
      cities,
    );
    expect(line?.winners.map((w) => w.name)).toEqual(["Red City", "Blue City"]);
  });

  it("leaves out an empty board, and one nobody scored on", () => {
    expect(finaleLines([board("Best Trader", [])], cities)).toEqual([]);
    expect(
      finaleLines(
        [
          board("Best Trader", [
            ["red", 0],
            ["blue", 0],
          ]),
        ],
        cities,
      ),
    ).toEqual([]);
  });
});

describe("finaleTitle", () => {
  it("counts the seasons", () => {
    expect(finaleTitle(1)).toBe("1 season together");
    expect(finaleTitle(4)).toBe("4 seasons together");
  });
});
