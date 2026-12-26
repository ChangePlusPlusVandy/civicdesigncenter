// REQ-072: the class debrief in the console once the game has ended, with
// the control that puts it on the projector (RULE-137).

import { publicHistory } from "@cs/engine";
import { Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DebriefPanel } from "../../debrief/DebriefPanel";
import { debriefOf } from "../../debrief/debrief";
import type { TabProps } from "./types";

export function DebriefTab({
  live: { scenario, state },
  act,
  connected,
}: TabProps & { connected: boolean }) {
  // The projector's view of the rounds, so both screens show the same.
  const debrief = debriefOf({
    scenario,
    rounds: publicHistory(state),
    gifts: state.gifts,
    endReason: state.endReason,
  });
  return (
    <DebriefPanel
      debrief={debrief}
      className="text-sm sm:text-base"
      action={
        <div className="flex flex-col items-end gap-1">
          <Button
            className="h-11 gap-2 px-4 text-base"
            variant={state.debrief ? "outline" : "default"}
            disabled={!connected}
            onClick={() =>
              void act({
                type: "showDebrief",
                payload: { shown: !state.debrief },
              })
            }
          >
            <Monitor className="size-4" aria-hidden="true" />
            {state.debrief ? "Show the closing card" : "Show on projector"}
          </Button>
          <p role="status" className="text-sm text-muted-foreground">
            {state.debrief
              ? "The projector shows this debrief."
              : "The projector shows the closing card."}
          </p>
        </div>
      }
    />
  );
}
