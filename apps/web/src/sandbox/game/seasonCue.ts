import { POLICIES, type MeetingResult, type PolicyId } from "@cs/idle";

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
  return `New rules: ${policyList(last.passed)}.`;
}

// A Town Meeting is announced on the projector when one opens while the page
// is open, not when the page opens mid-meeting.
export function meetingOpened(wasOpen: boolean | null, isOpen: boolean) {
  return wasOpen === false && isOpen;
}

// The line under "Time to vote": the rules on the ballot.
export function ballotLine(policyIds: readonly PolicyId[]): string {
  return policyIds.length ? `On the ballot: ${policyList(policyIds)}.` : "";
}

// "Clean Air Act, Free Trade and Forest Reserve".
function policyList(ids: readonly PolicyId[]): string {
  const names = ids.map((id) => POLICIES[id].name);
  const last = names.pop();
  return names.length ? `${names.join(", ")} and ${last}` : `${last}`;
}
