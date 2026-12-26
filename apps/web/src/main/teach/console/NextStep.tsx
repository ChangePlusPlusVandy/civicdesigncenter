// REQ-042: the one button that moves the game on, and who it would cut off.

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cityName, PHASES } from "../../look";
import { Confirm } from "../../ui";
import { isRunning, playersOf, readiness } from "./round";
import type { TabProps } from "./types";

// After a step the button turns into the next one under the pointer; it stays
// off this long so a double click can't skip a phase.
const REST_MS = 1200;

export function NextStep({
  live,
  act,
  connected,
}: TabProps & { connected: boolean }) {
  const { scenario, state, room } = live;
  const [asking, setAsking] = useState(false);
  const [resting, setResting] = useState(false);
  const busy = useRef(false);
  const hintId = useId();
  const { phase } = state;
  if (phase === "ended") return null;

  const { next } = PHASES[state.phase];
  const { waiting } = readiness(state, room);
  const unassigned = playersOf(room, null).length;
  const canBeReady = state.phase === "auction" || state.phase === "build";
  const names = waiting.map((id) => cityName(scenario, id)).join(", ");
  const warning =
    canBeReady && waiting.length > 0
      ? `Not ready yet: ${names}.`
      : state.phase === "lobby" && unassigned > 0
        ? `${unassigned === 1 ? "1 player has" : `${unassigned} players have`} no team yet. You can still move them after the start.`
        : null;

  const advance = async () => {
    if (busy.current) return;
    busy.current = true;
    setResting(true);
    await act(
      phase === "lobby"
        ? { type: "startGame", payload: {} }
        : { type: "advancePhase", payload: { from: phase } },
    );
    setTimeout(() => {
      busy.current = false;
      setResting(false);
    }, REST_MS);
  };

  // Why the button is off while paused, as visible text rather than a hover
  // title, so it reads on a touch screen too (REQ-101).
  const pausedHint = state.paused && isRunning(state.phase);
  return (
    <>
      <Button
        className="h-11 min-w-40 px-5 text-base"
        disabled={resting || state.paused || !connected}
        aria-describedby={pausedHint ? hintId : undefined}
        onClick={() => (warning ? setAsking(true) : void advance())}
      >
        {next}
      </Button>
      {asking && warning ? (
        <Confirm
          title={`${next}?`}
          body={warning}
          action={next}
          onConfirm={() => void advance()}
          onClose={() => setAsking(false)}
        />
      ) : null}
      {isRunning(state.phase) ? (
        <Button
          variant="outline"
          className="h-11"
          disabled={!connected}
          onClick={() =>
            void act({
              type: state.paused ? "resumeGame" : "pauseGame",
              payload: {},
            })
          }
        >
          {state.paused ? "Resume" : "Pause"}
        </Button>
      ) : null}
      {pausedHint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          Resume the game first.
        </p>
      ) : null}
    </>
  );
}
