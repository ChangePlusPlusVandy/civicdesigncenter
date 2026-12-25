import type { GameState, Phase } from "@cs/engine";
import type { TitleCardText } from "@/components/TitleCard";
import type { Sound } from "@/lib/sound";
import { PHASES } from "./look";

// How long a phase's title card stays up (REQ-038).
export const PHASE_CARD_MS = 2600;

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

// What the card says: the round, the phase's name, and what to do now.
export function phaseCardText(
  state: Pick<GameState, "phase" | "round" | "endReason">,
): TitleCardText {
  const { phase, round } = state;
  return {
    eyebrow: phase === "ended" ? "The end" : `Round ${round}`,
    title: PHASES[phase].name,
    line:
      phase === "ended" && state.endReason === "resources_exhausted"
        ? "Nature has nothing left to take. Talk about what happened."
        : PHASES[phase].student,
  };
}
