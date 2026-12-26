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

// A city's research path for the projector, short enough to read from the
// back of the room: the branch it committed to (or null), every idea it
// learned in order (icon and name), and what it's studying now.
export interface ResearchPath {
  branch: string | null;
  learned: { icon: string; name: string }[];
  studying: { icon: string; name: string } | null;
}

export function researchPath(research: ResearchView): ResearchPath {
  const idea = (id: ResearchView["done"][number]) => ({
    icon: RESEARCH[id].icon,
    name: RESEARCH[id].name,
  });
  return {
    branch: research.branch ? RESEARCH_BRANCHES[research.branch].name : null,
    learned: research.done.map(idea),
    studying: research.current ? idea(research.current.id) : null,
  };
}
