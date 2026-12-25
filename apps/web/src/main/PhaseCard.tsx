import { useEffect, useRef } from "react";
import type { GameState } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { Confetti } from "@/components/Confetti";
import { TitleCard, type TitleCardText } from "@/components/TitleCard";
import { useTimed } from "@/lib/useTimed";
import {
  PHASE_CARD_MS,
  phaseCardText,
  phaseChanged,
  wonNames,
} from "./phaseCue";

// Long enough for the last confetti piece to land.
const BURST_MS = 3000;

// A title card when the phase changes (REQ-038). On a team's page (`cityId`),
// the build card names the lots the team won, with a burst of confetti when
// it won any. Neither blocks input, and reduced motion hides the confetti.
export function PhaseCard({
  state: { phase, round, endReason, lotResults },
  scenario,
  cityId,
}: {
  state: Pick<GameState, "phase" | "round" | "endReason" | "lotResults">;
  scenario?: Scenario;
  cityId?: string | null;
}) {
  const previous = useRef<GameState["phase"] | null>(null);
  const [card, show] = useTimed<TitleCardText>(PHASE_CARD_MS);
  const [burst, celebrate] = useTimed<number>(BURST_MS);

  useEffect(() => {
    const before = previous.current;
    previous.current = phase;
    if (!phaseChanged(before, phase)) return;
    const won =
      scenario && cityId && phase === "build"
        ? wonNames(scenario, lotResults, cityId)
        : undefined;
    show(phaseCardText({ phase, round, endReason }, won));
    if (won?.length) celebrate(Date.now());
  }, [phase, round, endReason, lotResults, scenario, cityId, show, celebrate]);

  return (
    <>
      {burst ? <Confetti key={burst} /> : null}
      <TitleCard text={card} />
    </>
  );
}
