import {
  RESEARCH,
  RESEARCH_BRANCHES,
  type CityId,
  type ResearchView,
} from "@cs/idle";

// This city's research, or an empty record before any.
export function researchFor(
  research: readonly ResearchView[],
  cityId: CityId,
): ResearchView {
  return (
    research.find((r) => r.cityId === cityId) ?? {
      cityId,
      done: [],
      current: null,
      branch: null,
    }
  );
}

// A city's choices in a few words: "Heavy industry · 2 ideas" or "Nothing
// yet".
export function branchLabel(research: ResearchView): string {
  const learned = research.done.length;
  const count = `${learned} idea${learned === 1 ? "" : "s"}`;
  const studying = research.current
    ? `studying ${RESEARCH[research.current.id].name}`
    : null;
  if (!learned && !studying) return "Nothing yet";
  const parts = [
    research.branch ? RESEARCH_BRANCHES[research.branch].name : null,
    learned ? count : null,
    studying,
  ].filter(Boolean);
  return parts.join(" · ");
}
