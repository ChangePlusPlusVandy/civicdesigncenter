import { useEffect, useRef } from "react";
import type { BuildingState, GameState } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { Confetti } from "@/components/Confetti";
import { TitleCard, type TitleCardText } from "@/components/TitleCard";
import { play } from "@/lib/sound";
import { useTimed } from "@/lib/useTimed";
import {
  PHASE_CARD_MS,
  phaseCardText,
  phaseChanged,
  phaseSound,
  wonNames,
} from "./phaseCue";

// Long enough for the last confetti piece to land.
const BURST_MS = 3000;

// A title card when the phase changes (REQ-038). With `sound`, a short sting
// plays with it: only the projector asks, so phones stay quiet. On a team's
// page (`cityId`), the build card names the lots the team won, with a burst
// of confetti when it won any. Neither blocks input, and reduced motion hides
// the confetti.
export function PhaseCard({
  state: { phase, round, endReason, lotResults, buildings = [] },
  sound = false,
  scenario,
  cityId,
  tradeOnly = false,
}: {
  state: Pick<GameState, "phase" | "round" | "endReason" | "lotResults"> & {
    buildings?: Pick<BuildingState, "city" | "cell">[];
  };
  sound?: boolean;
  scenario?: Scenario;
  cityId?: string | null;
  tradeOnly?: boolean;
}) {
  const previous = useRef<GameState["phase"] | null>(null);
  const [card, show] = useTimed<TitleCardText>(PHASE_CARD_MS);
  const [burst, celebrate] = useTimed<number>(BURST_MS);

  const stored = buildings.some((b) => b.city === cityId && !b.cell);

  useEffect(() => {
    const before = previous.current;
    previous.current = phase;
    const sting = sound ? phaseSound(before, phase) : null;
    if (sting) play(sting);
    if (!phaseChanged(before, phase)) return;
    const won =
      scenario && cityId && phase === "build"
        ? wonNames(scenario, lotResults, cityId)
        : undefined;
    show(
      phaseCardText(
        { phase, round, endReason },
        won && { won, stored, tradeOnly },
      ),
    );
    if (won?.length) celebrate(Date.now());
  }, [
    phase,
    round,
    endReason,
    lotResults,
    scenario,
    cityId,
    stored,
    tradeOnly,
    show,
    celebrate,
    sound,
  ]);

  return (
    <>
      {burst ? <Confetti key={burst} /> : null}
      <TitleCard text={card} />
    </>
  );
}
