// The teacher's roster controls (REQ-109): lock the game, and move, rename or
// remove a student.

import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
import { Lock, LockOpen } from "lucide-react";
import type {
  Ack,
  CityId,
  ClientIntent,
  PrivateCity,
  RosterEntry,
} from "@cs/idle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/main/ui";
import { saveName, type Admin } from "@/sandbox/game/roster";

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

// The rename form's fields, without the dialog around it. `error` is the
// server's reason the last name was refused, shown under the field.
export function RenameForm({
  name,
  current,
  error,
  saving,
  inputRef,
  onChange,
  onSubmit,
  onCancel,
}: {
  name: string;
  current: string;
  error: string;
  saving: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onChange: (name: string) => void;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
}) {
  const trimmed = name.trim();
  return (
    <form onSubmit={onSubmit} noValidate>
      <label htmlFor="rename-name" className="text-sm font-semibold">
        New name
      </label>
      <Input
        ref={inputRef}
        id="rename-name"
        value={name}
        maxLength={24}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "rename-error" : undefined}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1.5"
      />
      {error ? (
        <p
          id="rename-error"
          role="alert"
          className="mt-1.5 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-11 min-w-11"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className="h-11 min-w-11"
          disabled={saving || trimmed.length < 2 || trimmed === current}
        >
          Save
        </Button>
      </div>
    </form>
  );
}

// Renames a student in a dialog. A refused name keeps the dialog open with
// the server's reason; Escape, Cancel or a tap outside closes it, and focus
// goes back to the Rename button.
export function RenameDialog({
  player,
  admin,
  onClose,
}: {
  player: Pick<RosterEntry, "playerId" | "name">;
  admin: Admin;
  onClose: () => void;
}) {
  const [name, setName] = useState(player.name);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Runs after the Modal inside has opened, so the field can take focus.
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    const result = await saveName(admin, player, name);
    setSaving(false);
    if (result.done) onClose();
    else {
      setError(result.error);
      input.current?.focus();
    }
  }

  return (
    <Modal title={`Rename ${player.name}`} onClose={onClose} closeOnBackdrop>
      <RenameForm
        name={name}
        current={player.name}
        error={error}
        saving={saving}
        inputRef={input}
        onChange={(next) => {
          setName(next);
          setError("");
        }}
        onSubmit={(event) => void submit(event)}
        onCancel={onClose}
      />
    </Modal>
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
  const [renaming, setRenaming] = useState(false);
  const report = (ack: Ack) => {
    if (!ack.ok) onError(ack.message);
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
        // 16 px on touch screens: iPad Safari zooms into any smaller field
        // it focuses.
        className="ml-auto h-7 rounded-lg border bg-card px-1 text-xs any-pointer-coarse:text-base"
      >
        {cities.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name.replace(" City", "")}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="inline-flex min-h-6 min-w-6 items-center justify-center rounded px-1 text-xs text-muted-foreground hover:text-foreground"
        aria-label={`Rename ${player.name}`}
        aria-haspopup="dialog"
        onClick={(event) => {
          // Safari doesn't focus a clicked button, and the dialog gives focus
          // back to whatever had it when it opened.
          event.currentTarget.focus();
          setRenaming(true);
        }}
      >
        Rename
      </button>
      {renaming ? (
        <RenameDialog
          player={player}
          admin={admin}
          onClose={() => setRenaming(false)}
        />
      ) : null}
      <button
        type="button"
        className="inline-flex min-h-6 min-w-6 items-center justify-center rounded px-1 text-xs text-muted-foreground hover:text-destructive"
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
