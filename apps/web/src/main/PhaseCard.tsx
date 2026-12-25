import { useEffect, useRef } from "react";
import type { GameState } from "@cs/engine";
import { TitleCard, type TitleCardText } from "@/components/TitleCard";
import { useTimed } from "@/lib/useTimed";
import { PHASE_CARD_MS, phaseCardText, phaseChanged } from "./phaseCue";

// A title card when the phase changes (REQ-038).
export function PhaseCard({
  state: { phase, round, endReason },
}: {
  state: Pick<GameState, "phase" | "round" | "endReason">;
}) {
  const previous = useRef<GameState["phase"] | null>(null);
  const [card, show] = useTimed<TitleCardText>(PHASE_CARD_MS);

  useEffect(() => {
    const before = previous.current;
    previous.current = phase;
    if (phaseChanged(before, phase)) {
      show(phaseCardText({ phase, round, endReason }));
    }
  }, [phase, round, endReason, show]);

  return <TitleCard text={card} />;
}
