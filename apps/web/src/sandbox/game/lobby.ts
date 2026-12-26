import type { CityId, GameMap, Phase, PublicCity } from "@cs/idle";
import type { TitleCardText } from "@/components/TitleCard";

// The projector's lobby: what the room reads while students join, before
// the teacher starts. Counts only, never names: the projector shows cities,
// not students (REQ-108).

// How many students are on each city, in the map's order.
export function joinCounts(
  cities: readonly PublicCity[],
): { id: CityId; name: string; color: string; count: number }[] {
  return cities.map(({ id, name, color, playerCount }) => ({
    id,
    name,
    color,
    count: playerCount,
  }));
}

// Everyone who has joined, across the cities.
export function totalJoined(cities: readonly PublicCity[]): number {
  return cities.reduce((sum, city) => sum + city.playerCount, 0);
}

// Under a city's name: "No one yet", "1 joined", "3 joined".
export function joinedText(count: number): string {
  return count > 0 ? `${count} joined` : "No one yet";
}

// The notes the map shows under each city's name.
export function lobbyNotes(
  cities: readonly PublicCity[],
): Partial<Record<CityId, string>> {
  return Object.fromEntries(
    cities.map((city) => [city.id, joinedText(city.playerCount)]),
  );
}

// The room-wide count under the join code.
export function totalText(total: number): string {
  if (total === 0) return "Waiting for the first student";
  return total === 1 ? "1 student has joined" : `${total} students have joined`;
}

// The one thing to do, in plain words.
export function lobbyInstruction(joinAddress: string): string {
  return `Go to ${joinAddress} and type the code`;
}

// What's at stake, from the map's own words: its blurb, then the river and
// woods every city shares (IDLE-PROTOTYPE §Why).
export function lobbyIntro(
  map: Pick<GameMap, "blurb" | "commonsNames">,
): string {
  const names = Object.values(map.commonsNames);
  const last = names.pop();
  const shared = names.length ? `${names.join(", ")} and ${last}` : last;
  return `${map.blurb} Every city shares ${shared}: use them up, and every city pays.`;
}

// The teacher started the game while this page watched the lobby (not when
// the page opens on a game already running).
export function kickedOff(previous: Phase | null, phase: Phase): boolean {
  return previous === "lobby" && phase === "running";
}

// How long the hand-off from the lobby lasts: the camera's glide onto the
// map (ARRIVAL_SECONDS), then the season beat (BEAT_SECONDS) with the
// title card. The tour waits until it's over.
export const KICKOFF_MS = 5600;

// The title card as the game begins.
export function kickoffCard(): TitleCardText {
  return {
    eyebrow: "The game begins",
    title: "Season 1",
    line: "Build your city, and look after what you share.",
  };
}
