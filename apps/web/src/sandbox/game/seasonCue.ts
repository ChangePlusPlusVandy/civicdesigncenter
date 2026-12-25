import { POLICIES, type MeetingResult } from "@cs/idle";

// How long the season's title card stays up. The camera's season beat runs
// for about the same time, so they read as one moment.
export const SEASON_CARD_MS = 3400;

// A new season is announced when it goes up while the page is open, not on
// the first projection (opening the page mid-season shows no card).
export function seasonStarted(previous: number | null, season: number) {
  return previous !== null && season > previous;
}

// The line under "Season N": what the Town Meeting that ended the last
// season decided, in plain words.
export function seasonLine(
  results: readonly MeetingResult[],
  season: number,
): string {
  const last = results.find((r) => r.season === season - 1);
  if (!last) return "A new season begins.";
  if (!last.passed.length) return "No new rules this season.";
  const names = last.passed.map((id) => POLICIES[id].name);
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `New rules: ${list}.`;
}
