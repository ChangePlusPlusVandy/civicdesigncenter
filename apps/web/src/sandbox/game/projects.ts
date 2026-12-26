import {
  PROJECTS,
  type Bundle,
  type CityId,
  type Good,
  type ProjectId,
  type ProjectView,
} from "@cs/idle";

// The most one tap gives of each kind: coins in fifties, goods in tens.
export const GIFT_STEP = { coins: 50, goods: 10 };

// What one "Give" tap pays for this key: a step, or less if the project
// needs less or the city has less. 0 means the button is off.
export function giftAmount(
  key: keyof Bundle,
  needed: number,
  have: { coins: number; goods: Record<Good, number> },
): number {
  const owned = key === "coins" ? have.coins : have.goods[key as Good];
  const step = key === "coins" ? GIFT_STEP.coins : GIFT_STEP.goods;
  return Math.max(Math.min(step, needed, Math.floor(owned)), 0);
}

// The message after a payment. It names no amount: the server takes less than
// was offered when a classmate paid first. The team feed shows what was given.
export function giftThanks(id: ProjectId): string {
  return `Your payment went to the ${PROJECTS[id].name}. Thank you!`;
}

// What is still to pay, key by key, leaving out what's already in.
export function stillNeeded(project: ProjectView): Bundle {
  const left: Bundle = {};
  for (const [key, amount] of Object.entries(project.cost)) {
    const rest = (amount ?? 0) - (project.paid[key as keyof Bundle] ?? 0);
    if (rest > 0) left[key as keyof Bundle] = rest;
  }
  return left;
}

// The projects a student's Civic tab lists: the shared ones, then their own
// city's.
export function projectsFor(
  projects: readonly ProjectView[],
  cityId: CityId,
): { shared: ProjectView[]; mine: ProjectView[] } {
  return {
    shared: projects.filter((p) => p.owner === null),
    mine: projects.filter((p) => p.owner === cityId),
  };
}

// Projects that finished since the last projection this page saw. Nothing
// on the first projection, so opening the page later shows no card.
export function newlyFinished(
  before: readonly ProjectView[] | null,
  now: readonly ProjectView[],
): ProjectView[] {
  if (!before) return [];
  const done = new Set(
    before.filter((p) => p.done).map((p) => `${p.id}:${p.owner}`),
  );
  return now.filter((p) => p.done && !done.has(`${p.id}:${p.owner}`));
}

// "Water Treatment Plant" or "Germantown's Library".
export function projectTitle(
  project: Pick<ProjectView, "id" | "owner">,
  cityName?: string,
): string {
  const name = PROJECTS[project.id].name;
  return project.owner && cityName ? `${cityName}'s ${name}` : name;
}
