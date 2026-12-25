// The teacher's roster controls (REQ-109): lock the game, and move, rename or
// remove a student.

import { Lock, LockOpen } from "lucide-react";
import type {
  Ack,
  CityId,
  ClientIntent,
  PrivateCity,
  RosterEntry,
} from "@cs/idle";
import { Button } from "@/components/ui/button";
import { renamePlayer, type Admin } from "@/sandbox/game/roster";

// Locks or unlocks the game. A locked game takes nobody new; students already
// in it can still come back. Hidden once the game has ended.
export function LockRoom({
  locked,
  ended,
  run,
}: {
  locked: boolean;
  ended: boolean;
  run: (intent: ClientIntent) => Promise<boolean>;
}) {
  if (ended) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {locked ? (
        <p className="text-sm text-muted-foreground">
          Locked: nobody new can join.
        </p>
      ) : null}
      <Button
        variant="outline"
        className="h-8 px-3"
        onClick={() =>
          void run({ type: "lockRoom", payload: { locked: !locked } })
        }
      >
        {locked ? (
          <LockOpen className="size-4" aria-hidden="true" />
        ) : (
          <Lock className="size-4" aria-hidden="true" />
        )}
        {locked ? "Unlock game" : "Lock game"}
      </Button>
    </div>
  );
}

// Move, rename and remove buttons for one student in the roster.
export function PlayerControls({
  player,
  cities,
  admin,
  onError,
}: {
  player: RosterEntry;
  cities: Pick<PrivateCity, "id" | "name">[];
  admin: Admin;
  onError: (message: string) => void;
}) {
  const report = (ack: Ack | null) => {
    if (ack && !ack.ok) onError(ack.message);
  };
  return (
    <>
      <select
        aria-label={`Move ${player.name}`}
        value={player.cityId}
        onChange={async (event) =>
          report(
            await admin({
              type: "movePlayer",
              playerId: player.playerId,
              cityId: event.target.value as CityId,
            }),
          )
        }
        className="ml-auto h-7 rounded-lg border bg-card px-1 text-xs"
      >
        {cities.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name.replace(" City", "")}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="rounded px-1 text-xs text-muted-foreground hover:text-foreground"
        aria-label={`Rename ${player.name}`}
        onClick={async () =>
          report(
            await renamePlayer(admin, player, (message, current) =>
              window.prompt(message, current),
            ),
          )
        }
      >
        Rename
      </button>
      <button
        type="button"
        className="rounded px-1 text-xs text-muted-foreground hover:text-destructive"
        aria-label={`Remove ${player.name}`}
        onClick={async () => {
          if (!window.confirm(`Remove ${player.name} from the game?`)) return;
          report(
            await admin({ type: "removePlayer", playerId: player.playerId }),
          );
        }}
      >
        ✕
      </button>
    </>
  );
}
