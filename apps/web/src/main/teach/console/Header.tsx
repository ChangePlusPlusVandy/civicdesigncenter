import { useState } from "react";
import { ArrowLeft, Check, Copy, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import type { GameDetails } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PHASES } from "../../look";
import { CityDot, Confirm } from "../../ui";
import { NextStep } from "./NextStep";
import { playersOf, readiness } from "./round";
import type { TabProps } from "./types";

const joinUrl = (code: string) => `${window.location.origin}/join?code=${code}`;

function CopyJoinLink({ code }: { code: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(joinUrl(code));
      setState("copied");
      setTimeout(() => setState("idle"), 2000);
    } catch {
      // No clipboard on a plain http address: show the link to copy by hand.
      setState("failed");
    }
  }
  if (state === "failed") {
    return (
      <input
        readOnly
        autoFocus
        aria-label="Join link"
        value={joinUrl(code)}
        onFocus={(e) => e.currentTarget.select()}
        className="h-10 w-64 max-w-full rounded-xl border border-input bg-card px-3 text-sm outline-none pointer-coarse:h-11 pointer-coarse:text-base focus-visible:ring-2 focus-visible:ring-ring"
      />
    );
  }
  return (
    <Button variant="outline" onClick={() => void copy()}>
      {state === "copied" ? (
        <Check className="size-4" aria-hidden="true" />
      ) : (
        <Copy className="size-4" aria-hidden="true" />
      )}
      <span aria-live="polite">
        {state === "copied" ? "Link copied" : "Copy join link"}
      </span>
    </Button>
  );
}

function OpenProjector({ game }: { game: GameDetails }) {
  return (
    <Button asChild variant="outline">
      {/* REQ-044. The key stays in the fragment, which is never sent. */}
      <a
        href={`/projector/${game.roomCode}#key=${encodeURIComponent(game.projectorKey)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        <ExternalLink className="size-4" aria-hidden="true" />
        Open projector
      </a>
    </Button>
  );
}

export function Header({
  live,
  act,
  game,
  connected,
}: TabProps & { game: GameDetails; connected: boolean }) {
  const { state, room } = live;
  const [ending, setEnding] = useState(false);
  const { ready, total } = readiness(state, room);
  const canBeReady = state.phase === "auction" || state.phase === "build";
  const online = room.players.filter((p) => p.connected).length;

  return (
    <header className="sticky top-0 z-20 border-b bg-card lg:static">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 pt-2">
        <Button asChild variant="ghost" className="-ml-2 px-2">
          <Link to="/teach">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Games
          </Link>
        </Button>
        <h1 className="mr-2 text-2xl font-semibold tracking-widest">
          <span className="sr-only">Room code </span>
          {room.roomCode}
        </h1>
        <CopyJoinLink code={room.roomCode} />
        <OpenProjector game={game} />
        <p
          role="status"
          className={cn(
            "ml-auto flex items-center gap-2 text-sm",
            connected
              ? "text-muted-foreground"
              : "font-semibold text-destructive",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-2.5 rounded-full",
              connected ? "bg-positive" : "bg-destructive",
            )}
          />
          {connected ? "Connected" : "Offline, reconnecting…"}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
        <NextStep live={live} act={act} connected={connected} />
        <p className="text-base font-semibold whitespace-nowrap">
          {state.phase === "lobby" ? "" : `Round ${state.round} · `}
          {PHASES[state.phase].name}
          {state.paused && state.phase !== "ended" ? (
            <span className="ml-2 rounded-lg bg-warn-soft px-2 py-1 text-sm text-accent-foreground">
              Paused
            </span>
          ) : null}
        </p>
        <p className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
          {canBeReady
            ? total === 0
              ? "No city has players yet"
              : `${ready} of ${total} cities ready`
            : `${online} of ${room.players.length} players online`}
        </p>
        {state.phase === "ended" ? null : (
          <Button
            variant="ghost"
            className="ml-auto text-destructive"
            disabled={!connected}
            onClick={() => setEnding(true)}
          >
            End game
          </Button>
        )}
      </div>
      <CityStrip live={live} canBeReady={canBeReady} />

      {ending ? (
        <Confirm
          title="End the game?"
          body="The game stops for everyone and can't be started again. You can still see the results and download the data."
          action="End game"
          onConfirm={() => void act({ type: "endGame", payload: {} })}
          onClose={() => setEnding(false)}
        />
      ) : null}
    </header>
  );
}

// Who is there and who is ready, in view on every tab.
function CityStrip({
  live: { scenario, state, room },
  canBeReady,
}: Pick<TabProps, "live"> & { canBeReady: boolean }) {
  if (state.phase === "lobby") return null;
  const unassigned = playersOf(room, null).length;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 border-t px-4 py-2 text-sm">
      <li className="text-muted-foreground">Players online</li>
      {scenario.cities.map((c) => {
        const players = playersOf(room, c.id);
        return (
          <li key={c.id} className="flex items-center gap-1.5">
            <CityDot color={c.color} />
            {c.name}
            <span className="text-muted-foreground tabular-nums">
              {players.filter((p) => p.connected).length}/{players.length}
            </span>
            {canBeReady && state.cities[c.id]?.ready ? <ReadyMark /> : null}
          </li>
        );
      })}
      {unassigned > 0 ? (
        <li className="font-semibold text-accent-foreground">
          {unassigned} without a team
        </li>
      ) : null}
    </ul>
  );
}

export function ReadyMark() {
  return (
    <span className="inline-flex items-center gap-1 text-sm font-semibold text-positive">
      <Check className="size-4" aria-hidden="true" />
      Ready
    </span>
  );
}
