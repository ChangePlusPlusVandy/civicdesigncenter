import { describe, expect, it } from "vitest";
import { constructionStage, risenShare } from "./construction";

describe("construction stages", () => {
  it("goes plot, foundation, scaffolding, landmark as payments come in", () => {
    expect(constructionStage(0, false)).toBe("planned");
    expect(constructionStage(0.1, false)).toBe("foundation");
    expect(constructionStage(0.34, false)).toBe("scaffold");
    expect(constructionStage(0.99, false)).toBe("scaffold");
    expect(constructionStage(1, true)).toBe("done");
  });

  it("raises the building inside the scaffolding", () => {
    expect(risenShare(1 / 3)).toBeCloseTo(0.25);
    expect(risenShare(0.99)).toBeLessThan(0.9);
    expect(risenShare(0.66)).toBeGreaterThan(risenShare(0.4));
  });
});
