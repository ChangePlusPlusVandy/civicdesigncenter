import type { GameState, LotResult, Phase } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import type { TitleCardText } from "@/components/TitleCard";
import type { Sound } from "@/lib/sound";
import { buildingName, PHASES } from "./look";

// How long a phase's title card stays up (REQ-038).
export const PHASE_CARD_MS = 2600;

// Why the game ended when nature ran out (RULE-090).
export const NATURE_GONE =
  "Nature has nothing left to take. Talk about what happened.";

// A card shows when the phase changes while the page is open: not on the
// first state (opening the page mid-phase), and not for the lobby.
export function phaseChanged(previous: Phase | null, phase: Phase): boolean {
  return previous !== null && previous !== phase && phase !== "lobby";
}

// The sting the projector plays with each card (REQ-038), from the sounds
// the sandbox already has.
const PHASE_SOUNDS: Record<Exclude<Phase, "lobby">, Sound> = {
  auction: "bell",
  build: "build",
  resolve: "season",
  ended: "finale",
};

// The sound for a phase change, or null when no card shows.
export function phaseSound(previous: Phase | null, phase: Phase): Sound | null {
  return phaseChanged(previous, phase) && phase !== "lobby"
    ? PHASE_SOUNDS[phase]
    : null;
}

// The names of the buildings a team won in the last auction, in lot order.
export function wonNames(
  scenario: Scenario,
  lotResults: LotResult[],
  cityId: string,
): string[] {
  return lotResults.flatMap((r) =>
    r.result === "won" && r.city === cityId
      ? [buildingName(scenario, r.buildingType)]
      : [],
  );
}

// What the card says: the round, the phase's name, and what to do now. A
// team's build card names what it won (`won`); the projector passes none.
export function phaseCardText(
  state: Pick<GameState, "phase" | "round" | "endReason">,
  won?: string[],
): TitleCardText {
  const { phase, round } = state;
  return {
    eyebrow: phase === "ended" ? "The end" : `Round ${round}`,
    title: PHASES[phase].name,
    line:
      phase === "ended" && state.endReason === "resources_exhausted"
        ? NATURE_GONE
        : phase === "build" && won
          ? wonLine(won)
          : PHASES[phase].student,
  };
}

function wonLine(won: string[]): string {
  if (won.length === 0) {
    return "No new buildings this round. Switch on the ones you want to run.";
  }
  // The same building twice reads "the Farm ×2", not "the Farm and the Farm".
  const counts = new Map<string, number>();
  for (const name of won) counts.set(name, (counts.get(name) ?? 0) + 1);
  const parts = [...counts].map(
    ([name, n]) => `the ${name}${n > 1 ? ` ×${n}` : ""}`,
  );
  const list =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `You won ${list}. Place ${won.length === 1 ? "it" : "them"} on your map.`;
}
