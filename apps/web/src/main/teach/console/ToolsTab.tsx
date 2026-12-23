import { useState } from "react";
import { Download } from "lucide-react";
import {
  EXPORT_FILES,
  type GameDetails,
  type GameExportFile,
} from "@cs/shared";
import { Button } from "@/components/ui/button";
import { downloadExport } from "../../api";
import { Confirm, Panel } from "../../ui";
import { isRunning } from "./round";
import type { TabProps } from "./types";

const RESETS = {
  cities: {
    name: "Reset cities",
    about: "Back to the starting resources, people, happiness and pollution.",
    lost: "Every city's resources, people, happiness and pollution go back to their starting values. Buildings, bids and nature stay as they are. This can't be undone.",
  },
  features: {
    name: "Reset nature",
    about: "Woods, water and deposits hold what they started with.",
    lost: "Everything the woods, water and deposits hold goes back to its starting value, pollution included. Cities and buildings stay as they are. This can't be undone.",
  },
  buildings: {
    name: "Remove all buildings",
    about: "Clears the map and every city's storage.",
    lost: "Every city loses all its buildings, on the map and in storage, and gets nothing back. The auction stays as it is. This can't be undone.",
  },
} as const;
type What = keyof typeof RESETS;

const FILES: Record<GameExportFile, string> = {
  "events.csv": "Everything that happened, one line each",
  "snapshots.csv": "Every city and nature at the end of each round",
};

export function ToolsTab({
  live,
  act,
  game,
  notify,
}: TabProps & {
  game: GameDetails;
  notify: (text: string, tone: "bad") => void;
}) {
  const [asking, setAsking] = useState<What | null>(null);
  const editable = isRunning(live.state.phase);
  return (
    <div className="space-y-4">
      <Panel title="Start over">
        <ul className="divide-y text-sm">
          {(Object.keys(RESETS) as What[]).map((what) => (
            <li
              key={what}
              className="flex min-h-14 flex-wrap items-center justify-between gap-3 py-2"
            >
              <span className="text-muted-foreground">
                {RESETS[what].about}
              </span>
              <Button
                variant="outline"
                className="w-52"
                disabled={!editable}
                onClick={() => setAsking(what)}
              >
                {RESETS[what].name}…
              </Button>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Download the data">
        <ul className="divide-y text-sm">
          {EXPORT_FILES.map((file) => (
            <li
              key={file}
              className="flex min-h-14 flex-wrap items-center justify-between gap-3 py-2"
            >
              <span className="text-muted-foreground">{FILES[file]}</span>
              <Button
                variant="outline"
                className="w-52"
                onClick={() => {
                  downloadExport(game.gameId, game.roomCode, file).catch(
                    (e: Error) => notify(e.message, "bad"),
                  );
                }}
              >
                <Download className="size-4" aria-hidden="true" />
                {file}
              </Button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-muted-foreground">
          Students' names are never in these files.
        </p>
      </Panel>
      {asking ? (
        <Confirm
          title={`${RESETS[asking].name}?`}
          body={RESETS[asking].lost}
          action={RESETS[asking].name}
          onConfirm={() =>
            void act({ type: "reset", payload: { what: asking } })
          }
          onClose={() => setAsking(null)}
        />
      ) : null}
    </div>
  );
}
