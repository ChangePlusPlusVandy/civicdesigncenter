// REQ-041, REQ-109: who is in the room, and moderation.

import { useState, type FormEvent } from "react";
import { EllipsisVertical, Lock, LockOpen } from "lucide-react";
import type { RoomPlayer, Scenario } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { CityDot, Confirm, Modal, Panel, Select } from "../../ui";
import type { Act } from "../../useNotices";
import { playersOf, spreadOut } from "./round";
import type { TabProps } from "./types";

// `wide` is the lobby's grid of teams; otherwise one narrow column.
export function Players({
  live,
  act,
  wide = false,
}: TabProps & { wide?: boolean }) {
  const { scenario, state, room } = live;
  const [managing, setManaging] = useState<string | null>(null);
  const [spreading, setSpreading] = useState(false);
  const managed = room.players.find((p) => p.participantId === managing);
  const unassigned = playersOf(room, null);
  const ended = state.phase === "ended";

  async function spread() {
    setSpreading(true);
    for (const payload of spreadOut(
      room,
      scenario.cities.map((c) => c.id),
    )) {
      const reply = await act({ type: "assignTeam", payload });
      if (!reply.ok) break;
    }
    setSpreading(false);
  }

  const list = (players: RoomPlayer[]) => (
    <ul>
      {players.map((p) => (
        <PlayerRow
          key={p.participantId}
          player={p}
          scenario={scenario}
          act={act}
          withTeam={wide || p.city === null}
          disabled={ended}
          onManage={() => setManaging(p.participantId)}
        />
      ))}
    </ul>
  );

  return (
    <Panel
      title={`Players (${room.players.length})`}
      aside={
        ended ? null : (
          <Button
            variant="outline"
            onClick={() =>
              void act({
                type: "lockRoom",
                payload: { locked: !room.locked },
              })
            }
          >
            {room.locked ? (
              <LockOpen className="size-4" aria-hidden="true" />
            ) : (
              <Lock className="size-4" aria-hidden="true" />
            )}
            {room.locked ? "Unlock room" : "Lock room"}
          </Button>
        )
      }
    >
      {room.locked ? (
        <p className="mb-3 rounded-xl bg-warn-soft px-3 py-2 text-sm text-accent-foreground">
          Locked: nobody new can join.
        </p>
      ) : null}
      {room.players.length === 0 ? (
        <p className="text-sm leading-6 text-muted-foreground">
          Nobody has joined yet. Names show up here as students join.
        </p>
      ) : null}

      {unassigned.length > 0 ? (
        <section aria-label="No team yet" className="mb-3 border-b pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-accent-foreground">
              No team yet ({unassigned.length})
            </h3>
            {ended ? null : (
              <Button
                variant="outline"
                disabled={spreading}
                onClick={() => void spread()}
              >
                {spreading ? "Moving…" : "Spread over teams"}
              </Button>
            )}
          </div>
          <div className={cn(wide && "gap-x-8 md:columns-2 xl:columns-3")}>
            {list(unassigned)}
          </div>
        </section>
      ) : null}

      <div
        className={cn(
          wide
            ? "grid gap-x-8 gap-y-5 md:grid-cols-2 xl:grid-cols-3"
            : "space-y-3",
        )}
      >
        {scenario.cities.map((c) => {
          const players = playersOf(room, c.id);
          const online = players.filter((p) => p.connected).length;
          return (
            <section key={c.id} aria-label={c.name}>
              <h3 className="flex min-h-7 items-center gap-2 text-sm font-semibold">
                <CityDot color={c.color} />
                <span className="truncate">{c.name}</span>
                <span className="font-normal whitespace-nowrap text-muted-foreground tabular-nums">
                  {players.length === 0
                    ? "empty"
                    : `${online}/${players.length} online`}
                </span>
              </h3>
              {list(players)}
            </section>
          );
        })}
      </div>

      {managed ? (
        <ManagePlayer
          player={managed}
          scenario={scenario}
          act={act}
          onClose={() => setManaging(null)}
        />
      ) : null}
    </Panel>
  );
}

function TeamSelect({
  player,
  scenario,
  act,
  className,
  id,
}: {
  player: RoomPlayer;
  scenario: Scenario;
  act: Act;
  className?: string;
  id?: string;
}) {
  return (
    <Select
      id={id}
      aria-label={`Team of ${player.username}`}
      value={player.city ?? ""}
      onChange={(e) =>
        void act({
          type: "assignTeam",
          payload: {
            participant: player.participantId,
            city: e.target.value || null,
          },
        })
      }
      className={className}
    >
      <option value="">No team</option>
      {scenario.cities.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </Select>
  );
}

function PlayerRow({
  player,
  scenario,
  act,
  withTeam,
  disabled,
  onManage,
}: {
  player: RoomPlayer;
  scenario: Scenario;
  act: Act;
  withTeam: boolean;
  disabled: boolean;
  onManage: () => void;
}) {
  return (
    <li className="flex min-h-10 break-inside-avoid items-center gap-2 py-0.5 text-sm">
      <span
        aria-hidden="true"
        className={cn(
          "ml-0.5 size-2 shrink-0 rounded-full",
          player.connected ? "bg-positive" : "ring-2 ring-input ring-inset",
        )}
      />
      <span
        title={player.username}
        className={cn(
          "min-w-0 flex-1 truncate",
          !player.connected && "text-muted-foreground",
        )}
      >
        {player.username}
        {player.connected ? null : " (offline)"}
      </span>
      {withTeam && !disabled ? (
        <TeamSelect
          player={player}
          scenario={scenario}
          act={act}
          className="w-32 px-2"
        />
      ) : null}
      {disabled ? null : (
        <button
          type="button"
          onClick={onManage}
          aria-label={`Manage ${player.username}`}
          className="grid size-10 shrink-0 place-items-center pointer-coarse:size-11 rounded-xl text-muted-foreground outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
        >
          <EllipsisVertical className="size-4" aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

function ManagePlayer({
  player,
  scenario,
  act,
  onClose,
}: {
  player: RoomPlayer;
  scenario: Scenario;
  act: Act;
  onClose: () => void;
}) {
  const participant = player.participantId;
  const [name, setName] = useState(player.username);
  const [pin, setPin] = useState<string | null>(null);
  const [kicking, setKicking] = useState(false);
  const trimmed = name.trim();

  async function rename(event: FormEvent) {
    event.preventDefault();
    await act({
      type: "renamePlayer",
      payload: { participant, name: trimmed },
    });
  }
  async function resetPin() {
    const reply = await act({ type: "resetSeat", payload: { participant } });
    if (reply.ok) setPin(reply.pin ?? "");
  }

  if (kicking) {
    return (
      <Confirm
        title={`Remove ${player.username}?`}
        body="They leave the game and lose their seat. What their team built stays. Lock the room if they shouldn't come back."
        action="Remove player"
        onConfirm={() =>
          void act({ type: "kickPlayer", payload: { participant } })
        }
        onClose={onClose}
      />
    );
  }
  return (
    <Modal title={player.username} onClose={onClose}>
      <div className="space-y-5 text-sm">
        <div>
          <label htmlFor="player-team" className="font-semibold">
            Team
          </label>
          <TeamSelect
            id="player-team"
            player={player}
            scenario={scenario}
            act={act}
            className="mt-1.5 block w-full"
          />
        </div>
        <form onSubmit={(e) => void rename(e)}>
          <label htmlFor="player-name" className="font-semibold">
            Name
          </label>
          <div className="mt-1.5 flex gap-2">
            <Input
              id="player-name"
              value={name}
              minLength={2}
              maxLength={24}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
              className="h-10 text-sm pointer-coarse:h-11 pointer-coarse:text-base"
            />
            <Button
              type="submit"
              variant="outline"
              disabled={trimmed.length < 2 || trimmed === player.username}
            >
              Rename
            </Button>
          </div>
        </form>
        <div>
          <h3 className="font-semibold">PIN</h3>
          {pin === null ? (
            <div className="mt-1.5 flex items-center justify-between gap-3">
              <p className="leading-5 text-muted-foreground">
                For a student who lost theirs. They are signed out until they
                join again with the new PIN.
              </p>
              <Button
                variant="outline"
                className="shrink-0"
                onClick={() => void resetPin()}
              >
                Reset PIN
              </Button>
            </div>
          ) : (
            <p role="status" className="mt-1.5 leading-6">
              {pin ? (
                <>
                  New PIN:{" "}
                  <strong className="text-2xl tracking-widest tabular-nums">
                    {pin}
                  </strong>
                  <br />
                  Tell it to {player.username} now. It isn't shown again.
                </>
              ) : (
                "The PIN was reset, but the server didn't send the new one."
              )}
            </p>
          )}
        </div>
        <div className="flex justify-between border-t pt-4">
          <Button
            variant="ghost"
            className="-ml-2 px-2 text-destructive"
            onClick={() => setKicking(true)}
          >
            Remove from game
          </Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}
