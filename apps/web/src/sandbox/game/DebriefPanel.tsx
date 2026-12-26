import { MonitorPlay, MonitorX } from "lucide-react";
import type { ClientIntent, Projection, StoryView } from "@cs/idle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Prompts, ThenAndNow, WhoPaid } from "./Debrief";
import { storySubtitle } from "./story";
import { surface } from "./format";
import { ValleyChart } from "./ValleyChart";

// The teacher console's Debrief panel once the game ends: the same chart,
// numbers, questions and payments as the projector's summary, and buttons to
// play the story on the projector again or hide it (showDebrief).
export function DebriefPanel({
  game,
  story,
  run,
}: {
  game: Projection;
  story: StoryView;
  run: (intent: ClientIntent) => Promise<boolean>;
}) {
  const showing = game.debrief.showing;
  return (
    <section
      aria-labelledby="debrief-panel-title"
      className={cn(surface, "space-y-4 p-4")}
    >
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <h2 id="debrief-panel-title" className="font-semibold text-xl">
            Debrief: the story of our valley
          </h2>
          <p className="text-sm text-muted-foreground">
            {storySubtitle(game, story)} ·{" "}
            <span className="font-semibold text-foreground">
              {showing ? "On the projector now" : "Not on the projector"}
            </span>
          </p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            onClick={() =>
              run({ type: "showDebrief", payload: { show: true } })
            }
          >
            <MonitorPlay className="size-4" aria-hidden="true" />
            {showing
              ? "Play it again on the projector"
              : "Show on the projector"}
          </Button>
          {showing ? (
            <Button
              variant="outline"
              onClick={() =>
                run({ type: "showDebrief", payload: { show: false } })
              }
            >
              <MonitorX className="size-4" aria-hidden="true" />
              Back to the map
            </Button>
          ) : null}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <h3 className="font-semibold">The river and woods over time</h3>
          <ValleyChart
            story={story}
            mapId={game.mapId}
            size="compact"
            className="h-72"
          />
          <ThenAndNow story={story} className="text-sm" />
        </div>
        <div className="min-w-0 space-y-4">
          <div>
            <h3 className="mb-2 font-semibold">Talk about it</h3>
            <Prompts story={story} />
          </div>
          <div className="text-sm">
            <h3 className="mb-2 text-base font-semibold">Who paid in</h3>
            <WhoPaid game={game} />
          </div>
        </div>
      </div>
    </section>
  );
}
