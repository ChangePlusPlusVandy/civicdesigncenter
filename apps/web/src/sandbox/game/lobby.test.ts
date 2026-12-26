import { describe, expect, it } from "vitest";
import { createGame, getMap, project, type PublicCity } from "@cs/idle";
import {
  joinCounts,
  joinedText,
  kickedOff,
  kickoffCard,
  KICKOFF_MS,
  lobbyInstruction,
  lobbyIntro,
  lobbyNotes,
  totalJoined,
  totalText,
} from "./lobby";
import { ARRIVAL_SECONDS, BEAT_SECONDS } from "@/world/cinematic";

// The projector's view of a lobby with Ana and Ben on one city and Cy on
// another.
function projectorCities(): PublicCity[] {
  const state = createGame(3, "nashville");
  const [first, second] = state.cityIds;
  return project(state, { kind: "projector" }, 1, [
    { playerId: "p1", name: "Ana", cityId: first! },
    { playerId: "p2", name: "Ben", cityId: first! },
    { playerId: "p3", name: "Cy", cityId: second! },
  ]).cities;
}

describe("the projector lobby's counts", () => {
  it("counts each city's students from the projection, in map order", () => {
    const cities = projectorCities();
    expect(joinCounts(cities).map((c) => c.count)).toEqual([2, 1, 0]);
    expect(joinCounts(cities).map((c) => c.id)).toEqual(
      cities.map((c) => c.id),
    );
    expect(totalJoined(cities)).toBe(3);
  });

  it("never carries a student's name (REQ-108)", () => {
    const cities = projectorCities();
    const shown = JSON.stringify([
      joinCounts(cities),
      lobbyNotes(cities),
      totalText(totalJoined(cities)),
    ]);
    expect(shown).not.toMatch(/Ana|Ben|Cy/);
  });

  it("says each city's count in plain words", () => {
    expect(joinedText(0)).toBe("No one yet");
    expect(joinedText(1)).toBe("1 joined");
    expect(joinedText(3)).toBe("3 joined");
    const cities = projectorCities();
    expect(Object.values(lobbyNotes(cities))).toEqual([
      "2 joined",
      "1 joined",
      "No one yet",
    ]);
  });

  it("says the room's count in plain words", () => {
    expect(totalText(0)).toBe("Waiting for the first student");
    expect(totalText(1)).toBe("1 student has joined");
    expect(totalText(12)).toBe("12 students have joined");
  });
});

describe("the projector lobby's words", () => {
  it("tells the room the one thing to do", () => {
    expect(lobbyInstruction("example.org/sandbox/join")).toBe(
      "Go to example.org/sandbox/join and type the code",
    );
  });

  it("states the stakes from the map's own description", () => {
    const nashville = getMap("nashville");
    const intro = lobbyIntro(nashville);
    expect(intro.startsWith(nashville.blurb)).toBe(true);
    expect(intro).toContain(
      "Cumberland River, Percy Warner Woods and Shelby Bottoms",
    );
    expect(lobbyIntro(getMap("classic"))).toContain(
      "The River, West Woods and East Woods",
    );
  });
});

describe("the kickoff", () => {
  it("starts only when the game begins while the lobby is watched", () => {
    expect(kickedOff("lobby", "running")).toBe(true);
    // Opening the page on a game already going, or any later change.
    expect(kickedOff(null, "running")).toBe(false);
    expect(kickedOff("running", "paused")).toBe(false);
    expect(kickedOff("lobby", "lobby")).toBe(false);
    expect(kickedOff("lobby", "ended")).toBe(false);
  });

  it("lasts through the camera's glide and season beat", () => {
    expect(KICKOFF_MS).toBeGreaterThanOrEqual(
      (ARRIVAL_SECONDS + BEAT_SECONDS) * 1000,
    );
    expect(kickoffCard().title).toBe("Season 1");
  });
});
