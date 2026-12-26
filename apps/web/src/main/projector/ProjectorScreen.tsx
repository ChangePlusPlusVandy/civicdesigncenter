import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Check, Pause, WifiOff } from "lucide-react";
import type { ProjectorProjection } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { unlockOnGesture } from "@/lib/sound";
import { cn } from "@/lib/utils";
import {
  buildingName,
  cityName,
  icon,
  num,
  PHASES,
  resourceName,
} from "../look";
import { MapView } from "../MapView";
import { CityDot } from "../ui";
import type { Live } from "../useRoom";
import { recentGifts } from "./recentGifts";
import { PhaseCard } from "../PhaseCard";
import { NATURE_GONE, PHASE_CARD_MS } from "../phaseCue";
import { DebriefPanel } from "../debrief/DebriefPanel";
import { debriefOf } from "../debrief/debrief";
import { FinaleCard } from "./FinaleCard";
import {
  CITY_NUMBERS,
  firstCue,
  nextCue,
  signed,
  type Change,
} from "./resolveCue";

type Props = { live: Live<ProjectorProjection> };

// The class's shared screen (REQ-030 – REQ-033). Everything is sized in em
// from one font size that follows the window, so it fills any projector
// without scrolling. It has no controls. On a touch screen the floor keeps
// its smallest text (0.8em) at 12 px, for an iPad in the hand; a laptop's
// short window keeps its rows instead. A portrait screen puts the map on top.
// In landscape the panels keep 38em, room for the cities table with numbers
// in the thousands, and the map takes what is left, up to half the width, so
// a 4:3 iPad shows a smaller map rather than a cut-off table (REQ-101).
export function ProjectorScreen({
  live,
  connected,
}: Props & { connected: boolean }) {
  // Browsers hold sound until the page is clicked or typed on. The projector
  // takes no game input (REQ-033), so any click or key just allows the phase
  // stings (REQ-038).
  useEffect(() => unlockOnGesture(window), []);
  const { scenario, state, room } = live;
  const running = state.phase !== "lobby" && state.phase !== "ended";
  const showLots = state.phase === "auction" || state.phase === "lobby";
  // Results that are there when the page opens have no phase card to wait for.
  const [sawLots, setSawLots] = useState(showLots);
  if (showLots && !sawLots) setSawLots(true);
  // The projection before this one, to show what resolving the round changed.
  const [cue, setCue] = useState(() => firstCue(state));
  const next = nextCue(cue, state);
  if (next !== cue) setCue(next);
  // Whether this page saw the game before it ended: only then does the
  // closing card rise in (REQ-038).
  const [sawPlay, setSawPlay] = useState(state.phase !== "ended");
  if (state.phase !== "ended" && !sawPlay) setSawPlay(true);
  // The teacher shows the debrief in place of the closing card (REQ-071).
  // It rises in only when this page saw the switch.
  const debrief = state.debrief?.shown ? state.debrief : null;
  const [sawCard, setSawCard] = useState(!debrief);
  if (!debrief && !sawCard) setSawCard(true);
  return (
    <main className="relative flex h-dvh flex-col gap-[0.8em] overflow-hidden bg-background p-[1em] text-[length:clamp(var(--floor),min(2.1vh,1.25vw),40px)] leading-[1.4] [--floor:12px] pointer-coarse:[--floor:15px] portrait:text-[length:clamp(var(--floor),min(1.5vh,2vw),40px)]">
      <header className="flex items-center gap-[1.6em] rounded-2xl border bg-card px-[1.2em] py-[0.5em]">
        <div>
          <p className="text-muted-foreground">
            Join at {window.location.host}/join
          </p>
          {/* The page's one heading, as in the teacher console (REQ-106). */}
          <h1 className="text-[2.6em] leading-[1.1] font-bold tracking-[0.12em]">
            <span className="sr-only">Room code </span>
            {room.roomCode}
          </h1>
        </div>
        <div aria-live="polite" className="flex-1">
          <p className="flex items-center gap-[0.6em] text-[1.9em] leading-[1.25] font-semibold tracking-tight">
            {running ? (
              <span className="tabular-nums">Round {state.round}</span>
            ) : null}
            <span className="rounded-lg bg-secondary px-[0.4em]">
              {PHASES[state.phase].name}
            </span>
            {state.paused ? (
              <span className="inline-flex items-center gap-[0.3em] rounded-lg bg-warn-soft px-[0.4em] text-accent-foreground">
                <Pause className="size-[0.8em]" aria-hidden="true" /> Paused
              </span>
            ) : null}
          </p>
          <p className="text-muted-foreground">
            {state.phase === "ended" &&
            state.endReason === "resources_exhausted"
              ? NATURE_GONE
              : PHASES[state.phase].student}
          </p>
        </div>
        {connected ? null : (
          <p
            role="status"
            className="inline-flex items-center gap-[0.4em] font-semibold text-accent-foreground"
          >
            <WifiOff className="size-[1.2em]" aria-hidden="true" />
            Reconnecting…
          </p>
        )}
        {state.phase === "auction" || state.phase === "build" ? (
          <p className="text-right">
            <span className="block text-[1.9em] leading-[1.25] font-semibold tabular-nums">
              {state.ready.count} of {state.ready.total}
            </span>
            <span className="text-muted-foreground">cities ready</span>
          </p>
        ) : null}
      </header>
      {debrief ? (
        // The debrief needs the width, so the map and the cities move below
        // it, smaller; the gift list gives way to the gifts per round
        // (REQ-071).
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-[0.8em]">
          <DebriefPanel
            debrief={debriefOf({
              scenario,
              rounds: debrief.rounds,
              gifts: state.gifts,
              endReason: state.endReason,
            })}
            reveal={sawCard}
          />
          <div className="grid grid-cols-[13em_minmax(0,1fr)] gap-[0.8em]">
            <MapView
              scenario={scenario}
              buildings={state.buildings}
              className="h-full w-full"
            />
            <Cities live={live} changes={null} />
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,auto)_minmax(38em,1fr)] gap-[0.8em] portrait:grid-cols-1 portrait:grid-rows-[minmax(0,1fr)_auto]">
          <MapView
            scenario={scenario}
            buildings={state.buildings}
            showCityNames
            className="h-full w-full max-w-[52vw] portrait:max-w-full"
          />
          <div className="flex min-h-0 flex-col gap-[0.8em]">
            <Cities live={live} changes={next.changes} />
            {state.phase === "ended" ? (
              // The closing card takes the place of the auction results and
              // the nature box, whose totals it shows; who gave to whom stays
              // below it (REQ-032, REQ-038).
              <div className="flex min-h-0 flex-1 flex-col gap-[0.8em]">
                <FinaleCard scenario={scenario} state={state} rise={sawPlay} />
                <Gifts live={live} />
              </div>
            ) : (
              <div className="grid min-h-0 flex-1 grid-cols-[5fr_6fr] gap-[0.8em]">
                {showLots ? (
                  <Lots live={live} />
                ) : (
                  <Results live={live} afterCard={sawLots} />
                )}
                <div className="flex min-h-0 flex-col gap-[0.8em]">
                  <Nature live={live} />
                  <Gifts live={live} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <PhaseCard state={state} sound />
    </main>
  );
}

function Box({
  title,
  note,
  className,
  children,
}: {
  title: string;
  note?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border bg-card px-[1em] py-[0.6em]",
        className,
      )}
    >
      <h2 className="text-[1.1em] font-semibold tracking-tight">
        {title}
        {note ? (
          <span className="text-[0.85em] font-normal text-muted-foreground">
            {" "}
            · {note}
          </span>
        ) : null}
      </h2>
      {children}
    </section>
  );
}

const STATS = ["population", "happiness", "pollution"] as const;

// REQ-031. In resolve, each city's row also shows what resolving the round
// changed (REQ-038).
export function Cities({
  live: { scenario, state, room },
  changes,
}: Props & { changes: Record<string, Change[]> | null }) {
  const canReady = state.phase === "auction" || state.phase === "build";
  const waiting = room.counts[""] ?? 0;
  const cities = scenario.cities.flatMap((c) => {
    const city = state.cities[c.id];
    return city ? [{ ...c, city }] : [];
  });
  return (
    <section
      aria-label="Cities"
      className="@container rounded-2xl border bg-card px-[1em] py-[0.5em]"
    >
      <table className="w-full tabular-nums">
        <thead>
          <tr className="text-right text-[0.85em] text-muted-foreground [&>th]:font-normal">
            <th className="text-left">
              {waiting > 0
                ? `${waiting} ${waiting === 1 ? "player has" : "players have"} no city yet`
                : "City"}
            </th>
            {CITY_NUMBERS.map((id) => (
              <th key={id} className="pl-[0.8em]">
                <span aria-hidden="true">{icon(id)}</span>{" "}
                {/* A narrow box keeps the column's icon and leaves the name
                    to screen readers, so "12,450" keeps its room. */}
                <span className="@max-[44em]:sr-only">
                  {resourceName(scenario, id)}
                </span>
              </th>
            ))}
            <th className="pl-[0.8em]">Players</th>
            {canReady ? <th className="pl-[0.8em]">Ready</th> : null}
            {changes ? <th className="pl-[0.8em]">This round</th> : null}
          </tr>
        </thead>
        <tbody>
          {cities.map(({ city, ...c }, i) => (
            <tr
              key={c.id}
              className="border-t text-right text-[1.25em] leading-[1.5]"
            >
              <th className="text-left font-semibold whitespace-nowrap">
                <CityDot color={c.color} /> {c.name}
              </th>
              {STATS.map((id) => (
                <td key={id} className="pl-[0.8em] whitespace-nowrap">
                  {num(city.stats[id])}
                </td>
              ))}
              <td className="pl-[0.8em] whitespace-nowrap">
                {num(city.wealth)}
              </td>
              <td className="pl-[0.8em]">{room.counts[c.id] ?? 0}</td>
              {canReady ? (
                <td>
                  {city.ready ? (
                    <Check
                      className="ml-auto size-[1.1em] text-positive"
                      strokeWidth={3}
                      role="img"
                      aria-label="Ready"
                    />
                  ) : (
                    <span className="text-muted-foreground">–</span>
                  )}
                </td>
              ) : null}
              {changes ? (
                <td className="pl-[0.8em] align-middle">
                  <ChangeChips
                    scenario={scenario}
                    changes={changes[c.id]}
                    row={i}
                  />
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// One city's changes as chips, such as "+3 people". They wipe in one city at
// a time once the phase card has gone, as the auction results do; a wipe, so
// the text never shows at partial contrast, and with reduced motion they
// simply appear (index.css).
function ChangeChips({
  scenario,
  changes,
  row,
}: {
  scenario: Scenario;
  changes: Change[] | undefined;
  row: number;
}) {
  if (!changes) return null;
  return (
    <div
      className="flex animate-row-reveal flex-wrap justify-end gap-[0.3em] text-[0.7em]"
      style={{ "--row": row, "--after": `${PHASE_CARD_MS}ms` } as CSSProperties}
    >
      {changes.length === 0 ? (
        <span className="text-muted-foreground">No change</span>
      ) : (
        changes.map(({ id, by }) => (
          <span
            key={id}
            className="rounded-md bg-secondary px-[0.4em] whitespace-nowrap"
          >
            {signed(by)} <span aria-hidden="true">{icon(id)}</span>{" "}
            {/* A narrow box, such as an iPad's, keeps the column's icon and
                leaves the name to screen readers, so the chips fit. */}
            <span className="@max-[42em]:sr-only">
              {resourceName(scenario, id).toLowerCase()}
            </span>
          </span>
        ))
      )}
    </div>
  );
}

// As many as fit at the smallest text size.
const MOST_ROWS = 6;

// A list that shows only the rows that fit whole: a row that would be cut
// off by the box's bottom edge wraps into a second column, out of sight, so
// a short window never shows half a row (REQ-101).
const WHOLE_ROWS =
  "flex min-h-0 flex-1 flex-col flex-wrap overflow-hidden [&>li]:w-full";

// In the title, so a class knows there are more lots than a short window
// shows: the "and 2 more" row is the first to go.
const lotCount = (n: number) =>
  n > 0 ? `${num(n)} ${n === 1 ? "lot" : "lots"}` : undefined;

function More({ all }: { all: number }) {
  return all > MOST_ROWS ? (
    <li className="py-[0.3em] text-muted-foreground">
      and {all - MOST_ROWS} more
    </li>
  ) : null;
}

function Lots({ live: { scenario, state } }: Props) {
  return (
    <Box title="Up for auction" note={lotCount(state.lots.length)}>
      {state.lots.length === 0 ? (
        <p className="text-muted-foreground">Nothing yet.</p>
      ) : null}
      <ul className={cn("divide-y", WHOLE_ROWS)}>
        {state.lots.slice(0, MOST_ROWS).map((lot) => (
          <li
            key={lot.id}
            className="flex flex-wrap justify-between gap-x-[1em] py-[0.3em]"
          >
            <span className="font-semibold">
              <span aria-hidden="true">{icon(lot.buildingType)}</span>{" "}
              {buildingName(scenario, lot.buildingType)}
            </span>
            <span className="whitespace-nowrap text-muted-foreground">
              pay in {resourceName(scenario, lot.resource).toLowerCase()}{" "}
              <span aria-hidden="true">{icon(lot.resource)}</span>
            </span>
          </li>
        ))}
        <More all={state.lots.length} />
      </ul>
    </Box>
  );
}

// Winning bids are public only once the auction has resolved, and the
// projection holds nothing before that (REQ-032, RULE-053).
function Results({
  live: { scenario, state },
  afterCard,
}: Props & { afterCard: boolean }) {
  return (
    <Box title="Auction results" note={lotCount(state.lotResults.length)}>
      {state.lotResults.length === 0 ? (
        <p className="text-muted-foreground">No results.</p>
      ) : null}
      <ul aria-live="polite" className={cn("divide-y", WHOLE_ROWS)}>
        {state.lotResults.slice(0, MOST_ROWS).map((r, i) => (
          <li
            key={r.id}
            // REQ-038: one by one, once the phase card is out of the way.
            className="animate-row-reveal py-[0.3em] leading-[1.3]"
            style={
              {
                "--row": i,
                "--after": `${afterCard ? PHASE_CARD_MS : 0}ms`,
              } as CSSProperties
            }
          >
            <span className="block font-semibold">
              <span aria-hidden="true">{icon(r.buildingType)}</span>{" "}
              {buildingName(scenario, r.buildingType)}
            </span>
            {r.result === "won" ? (
              <>
                {cityName(scenario, r.city)} paid {paid(scenario, r, r.amount)}
              </>
            ) : r.result === "tie" ? (
              <>
                Tie: {r.tiedCities.map((c) => cityName(scenario, c)).join(", ")}
                . Each paid {paid(scenario, r, r.cost)}
              </>
            ) : (
              <span className="text-muted-foreground">No bids</span>
            )}
          </li>
        ))}
        <More all={state.lotResults.length} />
      </ul>
    </Box>
  );
}

const paid = (scenario: Scenario, r: { resource: string }, n: number) =>
  `${num(n)} ${resourceName(scenario, r.resource).toLowerCase()}`;

function Nature({ live: { scenario, state } }: Props) {
  const features = scenario.features.filter(
    (f) => Object.keys(f.stocks).length > 0,
  );
  return (
    <Box title="Nature" note="small number: at the start" className="shrink-0">
      <ul className="divide-y tabular-nums">
        {features.map((f) => (
          <li
            key={f.id}
            className="flex flex-wrap justify-between gap-x-[0.6em] py-[0.25em]"
          >
            <span className="font-semibold">{f.name}</span>
            <span className="flex gap-[0.6em]">
              {Object.entries(f.stocks).map(([id, start]) => (
                <span key={id} className="whitespace-nowrap">
                  <span aria-hidden="true">{icon(id)}</span>
                  <span className="sr-only">
                    {resourceName(scenario, id)}
                  </span>{" "}
                  <span className="text-[1.15em] font-semibold">
                    {num(state.features[f.id]?.stocks[id] ?? 0)}
                  </span>{" "}
                  <span className="text-[0.8em] text-muted-foreground">
                    {num(start)}
                  </span>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Box>
  );
}

function Gifts({ live: { scenario, state } }: Props) {
  // Gifts listed when the page opens are not news.
  const [seen] = useState(state.gifts.length);
  return (
    <GiftList
      scenario={scenario}
      gifts={state.gifts}
      seen={seen}
      className="min-h-0 flex-1"
    />
  );
}

// Who gave to whom, never how much (REQ-032). A gift that arrives while the
// page is open wipes in once, like the auction results (REQ-025).
export function GiftList({
  scenario,
  gifts,
  seen,
  className,
}: {
  scenario: Scenario;
  gifts: ProjectorProjection["gifts"];
  seen: number;
  className?: string;
}) {
  const rows = recentGifts(gifts, 5);
  return (
    <Box title="Gifts" className={className}>
      {gifts.length === 0 ? (
        <p className="text-muted-foreground">No gifts yet.</p>
      ) : null}
      <ul aria-live="polite" className={WHOLE_ROWS}>
        {rows.map(({ id, from, to }) => (
          // No --row: a delay that changes as later gifts push a row down
          // would start its wipe again.
          <li
            key={id}
            className={id >= seen ? "animate-row-reveal" : undefined}
          >
            <span aria-hidden="true">🎁</span> {cityName(scenario, from)} gave
            to {cityName(scenario, to)}
          </li>
        ))}
      </ul>
    </Box>
  );
}
