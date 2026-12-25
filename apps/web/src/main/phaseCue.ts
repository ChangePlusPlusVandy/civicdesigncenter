import type { GameState, Phase } from "@cs/engine";
import type { TitleCardText } from "@/components/TitleCard";
import { PHASES } from "./look";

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
        ? NATURE_GONE
        : PHASES[phase].student,
  };
}
