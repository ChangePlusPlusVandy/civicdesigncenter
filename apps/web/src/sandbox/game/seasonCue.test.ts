import { describe, expect, it } from "vitest";
import type { MeetingResult } from "@cs/idle";
import {
  ballotLine,
  meetingOpened,
  seasonLine,
  seasonStarted,
} from "./seasonCue";

describe("seasonStarted", () => {
  it("announces a season that starts while the page is open", () => {
    expect(seasonStarted(1, 2)).toBe(true);
  });

  it("stays quiet on the first projection and when nothing changed", () => {
    expect(seasonStarted(null, 3)).toBe(false);
    expect(seasonStarted(2, 2)).toBe(false);
  });
});

describe("seasonLine", () => {
  const result = (season: number, passed: MeetingResult["passed"]) =>
    ({ season, passed, failed: [], tally: {} }) as MeetingResult;

  it("names the rules the last Town Meeting passed", () => {
    expect(seasonLine([result(1, ["river-protection"])], 2)).toBe(
      "New rules: River Protection.",
    );
    expect(seasonLine([result(1, ["river-protection", "free-trade"])], 2)).toBe(
      "New rules: River Protection and Free Trade.",
    );
  });

  it("says when nothing passed, or there was no meeting", () => {
    expect(seasonLine([result(1, [])], 2)).toBe("No new rules this season.");
    expect(seasonLine([], 2)).toBe("A new season begins.");
  });
});

describe("meetingOpened", () => {
  it("announces a meeting that opens while the page is open", () => {
    expect(meetingOpened(false, true)).toBe(true);
  });

  it("stays quiet when the page opens mid-meeting, and as it closes", () => {
    expect(meetingOpened(null, true)).toBe(false);
    expect(meetingOpened(true, true)).toBe(false);
    expect(meetingOpened(true, false)).toBe(false);
  });
});

describe("ballotLine", () => {
  it("lists the rules on the ballot", () => {
    expect(ballotLine(["river-protection"])).toBe(
      "On the ballot: River Protection.",
    );
    expect(ballotLine(["clean-air", "free-trade", "forest-reserve"])).toBe(
      "On the ballot: Clean Air Act, Free Trade and Forest Reserve.",
    );
    expect(ballotLine([])).toBe("");
  });
});
