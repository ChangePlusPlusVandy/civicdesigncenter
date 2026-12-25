import type { Leaderboard, PublicCity } from "@cs/idle";

// One line of the closing card: a leaderboard and the city or cities at its
// top (a tie names every city that shares first place). A board where the
// best score is 0 (no trades at all, say) has no winner and is left out.
export interface FinaleLine {
  title: string;
  winners: Pick<PublicCity, "id" | "name" | "color">[];
}

export function finaleLines(
  boards: readonly Leaderboard[],
  cities: readonly PublicCity[],
): FinaleLine[] {
  return boards.flatMap((board) => {
    const top = board.ranking[0];
    if (!top || top.value <= 0) return [];
    const winners = board.ranking
      .filter((row) => row.value === top.value)
      .map((row) => cities.find((city) => city.id === row.cityId))
      .filter((city): city is PublicCity => city !== undefined)
      .map(({ id, name, color }) => ({ id, name, color }));
    return winners.length ? [{ title: board.title, winners }] : [];
  });
}

// "3 seasons together", for the closing card's title.
export function finaleTitle(seasons: number): string {
  return seasons === 1 ? "1 season together" : `${seasons} seasons together`;
}
