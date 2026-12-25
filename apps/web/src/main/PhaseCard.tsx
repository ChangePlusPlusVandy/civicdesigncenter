import { useEffect, useRef } from "react";
import type { GameState } from "@cs/engine";
import { TitleCard, type TitleCardText } from "@/components/TitleCard";
import { play } from "@/lib/sound";
import { useTimed } from "@/lib/useTimed";
import {
  PHASE_CARD_MS,
  phaseCardText,
  phaseChanged,
  phaseSound,
} from "./phaseCue";

// A title card when the phase changes (REQ-038). With `sound`, a short sting
// plays with it: only the projector asks, so phones stay quiet.
export function PhaseCard({
  state: { phase, round, endReason },
  sound = false,
}: {
  state: Pick<GameState, "phase" | "round" | "endReason">;
  sound?: boolean;
}) {
  const previous = useRef<GameState["phase"] | null>(null);
  const [card, show] = useTimed<TitleCardText>(PHASE_CARD_MS);

  useEffect(() => {
    const before = previous.current;
    previous.current = phase;
    if (phaseChanged(before, phase)) {
      show(phaseCardText({ phase, round, endReason }));
    }
    const sting = sound ? phaseSound(before, phase) : null;
    if (sting) play(sting);
  }, [phase, round, endReason, show, sound]);

  return <TitleCard text={card} />;
}
