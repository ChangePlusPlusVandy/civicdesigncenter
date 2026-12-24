import { Check, Pause, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { TeamProjection } from "@cs/engine";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { cityOf, PHASES } from "../look";
import { CityDot, Modal } from "../ui";
import type { Act } from "../useNotices";
import type { Live } from "../useRoom";
import type { Seat } from "../session";
import { blocked, type Situation } from "./rules";

// REQ-024, RULE-052.
export function PhaseBar({
  live,
  seat,
  now,
  act,
  tradeOnly = false,
}: {
  live: Live<TeamProjection>;
  seat: Seat;
  now: Situation;
  act: Act;
  tradeOnly?: boolean;
}) {
  const { scenario, state, room } = live;
  const [showTeam, setShowTeam] = useState(false);
  const city = cityOf(scenario, state.cityId);
  const phase = PHASES[state.phase];
  const ready = state.city?.ready ?? false;
  const canReady = state.phase === "auction" || state.phase === "build";
  const running = state.phase !== "lobby" && state.phase !== "ended";
  const team = room.players;
  // The teacher may have renamed the player since they joined.
  const name =
    team.find((p) => p.participantId === seat.participantId)?.username ??
    seat.username;

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-card px-4 py-2">
      <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <CityDot color={city?.color} />
        {city?.name}
      </h1>
      <p className="flex items-center gap-2 text-sm font-semibold">
        {running ? (
          <span className="tabular-nums">Round {state.round}</span>
        ) : null}
        <span className="rounded-lg bg-secondary px-2 py-1">{phase.name}</span>
        {state.paused ? (
          <span className="inline-flex items-center gap-1 rounded-lg bg-warn-soft px-2 py-1 text-accent-foreground">
            <Pause className="size-3.5" aria-hidden="true" /> Paused
          </span>
        ) : null}
      </p>
      <p
        aria-live="polite"
        className="order-last w-full min-w-0 text-sm leading-5 text-muted-foreground xl:order-none xl:w-auto xl:flex-1"
      >
        {phase.student}
      </p>
      <div className="ml-auto flex items-center gap-2">
        {canReady ? (
          <>
            <span className="text-sm text-muted-foreground tabular-nums max-sm:sr-only">
              {state.ready.count} of {state.ready.total} cities ready
            </span>
            <button
              type="button"
              aria-pressed={ready}
              disabled={blocked("setReady", now) !== null}
              onClick={() =>
                void act({ type: "setReady", payload: { ready: !ready } })
              }
              className={cn(
                "flex h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50",
                ready
                  ? "border-positive bg-positive text-primary-foreground"
                  : "border-input bg-card hover:bg-secondary",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-5 place-items-center rounded-md border",
                  ready ? "border-card" : "border-muted-foreground",
                )}
              >
                {ready ? <Check className="size-4" /> : null}
              </span>
              We&apos;re ready
            </button>
          </>
        ) : null}
        <Button
          variant="outline"
          className="h-11 px-3"
          onClick={() => setShowTeam(true)}
          aria-label={`${name}: my PIN and team`}
        >
          <Users className="size-4" aria-hidden="true" />
          <span className="max-w-28 truncate">{name}</span>
        </Button>
      </div>
      {showTeam ? (
        <Modal title={name} onClose={() => setShowTeam(false)}>
          <p className="text-sm leading-6 text-muted-foreground">
            Your PIN is{" "}
            <strong className="text-lg text-foreground tabular-nums">
              {seat.pin}
            </strong>
            . Use it with your name to come back on another device. The game
            code is <strong className="text-foreground">{room.roomCode}</strong>
            .
          </p>
          <h3 className="mt-4 text-sm font-semibold">
            Playing for {city?.name}
          </h3>
          <ul className="mt-1 text-sm leading-7">
            {team.map((p) => (
              <li key={p.participantId}>
                {p.username}
                {p.participantId === seat.participantId ? " (you)" : ""}
                {p.connected ? null : (
                  <span className="text-muted-foreground"> · offline</span>
                )}
              </li>
            ))}
          </ul>
          <Button asChild variant="outline" className="mt-4 h-11 w-full">
            <Link
              to={`/${tradeOnly ? "city" : "play"}/${room.roomCode}`}
              onClick={() => setShowTeam(false)}
            >
              {tradeOnly ? "Show the whole city" : "Show only trading"}
            </Link>
          </Button>
        </Modal>
      ) : null}
    </header>
  );
}
