import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { RotateCcw, RotateCw, Volume2, VolumeX, WifiOff } from "lucide-react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import {
  BUILDINGS,
  getMap,
  hasBonusAt,
  placementProblem,
  type BuildableKind,
  type ClientIntent,
  type PrivateCity,
  type Projection,
  type Tile,
} from "@cs/idle";
import { normalizeRoomCode } from "@cs/shared";
import { Button } from "@/components/ui/button";
import {
  BuildPanel,
  DETAILS_TITLE_ID,
  SpotPicker,
  TileDetails,
  type Run,
} from "@/sandbox/game/play/BuildPanel";
import { MyBuildings } from "@/sandbox/game/play/MyBuildings";
import { spotAt, type ListSpot } from "@/sandbox/game/myBuildings";
import {
  CityPanel,
  MeetingModal,
  PhaseCard,
  SeasonReportModal,
} from "@/sandbox/game/play/CityPanels";
import { MarketPanel, TradePanel } from "@/sandbox/game/play/EconomyPanels";
import { NewsFeed } from "@/sandbox/game/play/NewsFeed";
import { PolicyPanel } from "@/sandbox/game/play/PolicyPanel";
import { LandPanel } from "@/sandbox/game/play/LandPanel";
import { MomentButton } from "@/sandbox/game/play/MomentButton";
import { ProjectsPanel } from "@/sandbox/game/play/ProjectsPanel";
import { ResearchPanel } from "@/sandbox/game/play/ResearchPanel";
import { ProjectCard } from "@/sandbox/game/ProjectCard";
import {
  clearSession,
  loadSession,
  type Session,
} from "@/sandbox/game/session";
import { describeEvent, panel } from "@/sandbox/game/format";
import { useCelebration, useToasts } from "@/sandbox/game/hooks";
import { Toasts } from "@/sandbox/game/ui";
import { advise, type Tip } from "@/sandbox/game/advisor";
import { AdvisorCard } from "@/sandbox/game/play/Advisor";
import { Confetti } from "@/components/Confetti";
import { StatBar } from "@/sandbox/game/play/StatBreakdown";
import { TutorialCard } from "@/sandbox/game/play/TutorialCard";
import { UnlockCard } from "@/sandbox/game/play/UnlockCard";
import {
  UNLOCK_SECTIONS,
  type UnlockCard as Unlock,
} from "@/sandbox/game/unlocks";
import { useUnlocks } from "@/sandbox/game/useUnlocks";
import type { StatId } from "@/sandbox/game/breakdown";
import {
  DemandChip,
  previewLine,
  useZoneMarks,
} from "@/sandbox/game/play/ZoneHints";
import { mapShortcut } from "@/sandbox/game/shortcuts";
import { isMuted, play, setMuted, type Sound } from "@/lib/sound";
import { useTutorial, type TutorialTarget } from "@/sandbox/game/tutorial";
import { SeasonCard } from "@/sandbox/game/SeasonCard";
import { useGame, type GameConnection } from "@/sandbox/game/useGame";
import { moveChoice } from "@/lib/roving";
import { cn } from "@/lib/utils";
import type { PlacementCell } from "@/world/Markers";
import { latestFlood } from "@/world/flood";
import { WebGLBoundary } from "@/world/WebGLBoundary";

const WorldCanvas = lazy(() =>
  import("@/world/WorldCanvas").then((module) => ({
    default: module.WorldCanvas,
  })),
);

type Tab = "build" | "market" | "trade" | "civic" | "city";

// Tutorial steps that point at the Build list or the tabs.
const TUTORIAL_LIST_TARGETS: TutorialTarget[] = [
  "build-farm",
  "build-house",
  "city-tab",
];
const TABS: { id: Tab; label: string }[] = [
  { id: "build", label: "Build" },
  { id: "market", label: "Market" },
  { id: "trade", label: "Trade" },
  { id: "civic", label: "Civic" },
  { id: "city", label: "City" },
];

function FullScreenMessage({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6 text-center">
      <div className="max-w-sm">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-3 leading-7 text-muted-foreground">{body}</p>
        {action ? <div className="mt-6">{action}</div> : null}
      </div>
    </main>
  );
}

export function PlayPage() {
  const code = normalizeRoomCode(useParams().code);
  const [params] = useSearchParams();
  const seat = params.get("seat") ?? undefined;
  const session = useMemo(
    () => (code ? loadSession(code, "player", seat) : null),
    [code, seat],
  );
  if (!code || session?.role !== "player") {
    return (
      <Navigate
        to={code ? `/sandbox/join?code=${code}` : "/sandbox/join"}
        replace
      />
    );
  }
  return <PlayerGame session={session} seat={seat} />;
}

function PlayerGame({
  session,
  seat,
}: {
  session: Extract<Session, { role: "player" }>;
  seat?: string;
}) {
  const auth = useMemo(
    () => ({ code: session.code, token: session.token }),
    [session],
  );
  const game = useGame(auth);

  if (game.status === "error") {
    return (
      <FullScreenMessage
        title="Can't open this game"
        body={game.error ?? "Something went wrong."}
        action={
          <Button
            asChild
            onClick={() => clearSession(session.code, "player", seat)}
          >
            <Link to={`/sandbox/join?code=${session.code}`}>Join again</Link>
          </Button>
        }
      />
    );
  }
  if (game.status === "removed") {
    return (
      <FullScreenMessage
        title="You left the game"
        body="Your teacher took you out of this game. Ask them if that was a mistake."
      />
    );
  }
  if (!game.state?.myCity) {
    return (
      <FullScreenMessage
        title="Loading your city…"
        body="Connecting to the game."
      />
    );
  }
  return (
    <PlayView
      code={session.code}
      game={game}
      state={game.state}
      city={game.state.myCity}
    />
  );
}

const ACTION_SOUNDS: Partial<Record<ClientIntent["type"], Sound>> = {
  build: "build",
  upgrade: "upgrade",
  marketBuy: "coin",
  marketSell: "coin",
  proposeTrade: "trade",
  acceptTrade: "trade",
  vote: "notify",
  reflect: "notify",
  buyLand: "build",
  tapMoment: "coin",
};

// Game-wide moments everyone should hear.
const EVENT_SOUNDS: Record<string, Sound> = {
  "game.started": "bell",
  "meeting.started": "bell",
  "policy.passed": "notify",
  "commons.collapsed": "warning",
  "event.triggered": "notify",
};

function useRun(
  game: GameConnection,
  push: ReturnType<typeof useToasts>["push"],
): Run {
  return useCallback(
    async (intent: ClientIntent, success?: string) => {
      const ack = await game.act(intent);
      if (!ack.ok) {
        play("error");
        push(ack.message, "bad");
        return false;
      }
      const sound = ACTION_SOUNDS[intent.type];
      if (sound) play(sound);
      if (success) push(success, "good");
      return true;
    },
    [game, push],
  );
}

function PlayView({
  code,
  game,
  state,
  city,
}: {
  code: string;
  game: GameConnection;
  state: Projection;
  city: PrivateCity;
}) {
  const map = getMap(state.mapId);
  const { toasts, push } = useToasts();
  const { burst, celebrate } = useCelebration();
  const [muted, setMutedState] = useState(isMuted);
  const run = useRun(game, push);
  const [tab, setTab] = useState<Tab>("build");
  const [placing, setPlacing] = useState<BuildableKind | null>(null);
  const [hovered, setHovered] = useState<Tile | null>(null);
  const [selected, setSelected] = useState<Tile | null>(null);
  // The "Your buildings" row that opened the details, for focus (#159).
  const [listSpot, setListSpot] = useState<ListSpot | null>(null);
  // Where a building was just placed from the panel, so focus can follow
  // its details and then come back to its row (REQ-106).
  const [builtAt, setBuiltAt] = useState<{ x: number; y: number } | null>(null);
  const [quarterTurns, setQuarterTurns] = useState(0);
  // An unlock card asking the city strip to open one stat's panel.
  const [statRequest, setStatRequest] = useState<{ stat: StatId } | null>(null);
  const [reportSeen, setReportSeen] = useState(
    () => city.lastReport?.season ?? 0,
  );

  // Toast new events, but not the backlog sent when we (re)connect.
  const lastSeq = useRef<number | null>(null);
  useEffect(() => {
    const newest = game.events.at(-1)?.seq ?? 0;
    if (lastSeq.current !== null) {
      for (const event of game.events) {
        if (event.seq <= lastSeq.current) continue;
        const message = describeEvent(event, map);
        if (message) push(message.text, message.tone);
        if (event.type === "goal.achieved") celebrate();
        else if (EVENT_SOUNDS[event.type])
          play(EVENT_SOUNDS[event.type] as Sound);
      }
    }
    lastSeq.current = newest;
  }, [game.events, push, map, celebrate]);

  // Other cities' answers to our offers, and their offers to us, show up in
  // the state rather than as events; spot what changed.
  const knownOffers = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const known = knownOffers.current;
    if (known) {
      for (const offer of state.offers) {
        const before = known.get(offer.id);
        const other = state.cities.find(
          (c) => c.id === (offer.from === city.id ? offer.to : offer.from),
        )?.name;
        if (!before && offer.to === city.id && offer.status === "open") {
          play("notify");
          push(
            `📦 ${other} sent you a trade offer. Check the Trade tab.`,
            "info",
          );
        } else if (before === "open" && offer.from === city.id) {
          if (offer.status === "accepted") {
            celebrate();
            push(`🤝 ${other} accepted your trade!`, "good");
          } else if (offer.status === "declined") {
            push(`${other} said no to your trade.`, "info");
          }
        }
      }
    }
    knownOffers.current = new Map(state.offers.map((o) => [o.id, o.status]));
  }, [state.offers, state.cities, city.id, push, celebrate]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const shortcut = mapShortcut(event);
      if (shortcut === "cancel") {
        setPlacing(null);
        setSelected(null);
      } else if (shortcut === "turn-left") {
        setQuarterTurns((turns) => turns - 1);
      } else if (shortcut === "turn-right") {
        setQuarterTurns((turns) => turns + 1);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const placementCells = useMemo<PlacementCell[] | undefined>(
    () =>
      placing
        ? map.plotTiles(map.cityInfo(city.id)).map(({ x, y }) => ({
            x,
            y,
            ok: placementProblem(map, city, placing, x, y) === null,
          }))
        : undefined,
    [placing, city, map],
  );

  useEffect(() => {
    if (selected && (listSpot || builtAt))
      document.getElementById(DETAILS_TITLE_ID)?.focus();
  }, [selected, listSpot, builtAt]);

  useZoneMarks({ map, city, placing, hovered, selected });

  async function handleTileClick(tile: Tile) {
    if (!placing) {
      setListSpot(null);
      setBuiltAt(null);
      setSelected(tile);
      return;
    }
    const problem = placementProblem(map, city, placing, tile.x, tile.y);
    if (problem) {
      push(problem.message, "bad");
      return;
    }
    const kind = placing;
    const built = await run(
      { type: "build", payload: { kind, x: tile.x, y: tile.y } },
      hasBonusAt(map, kind, tile.x, tile.y)
        ? `${BUILDINGS[kind].name} built, with a bonus! ✨`
        : `${BUILDINGS[kind].name} built!`,
    );
    if (built) {
      // The details replace the panel, taking the focused spot with them.
      // When focus was there (or nowhere), move it to the details' title.
      const focused = document.activeElement;
      const fromPanel =
        !focused ||
        focused === document.body ||
        !!document.getElementById("side-panel")?.contains(focused);
      setPlacing(null);
      // During the tutorial's build and City tab steps, stay on the tabs so
      // the next step ("build Houses the same way", "open the City tab") is
      // right there; otherwise show the new building's details.
      if (tutorial.step && TUTORIAL_LIST_TARGETS.includes(tutorial.step.target))
        setTab("build");
      else {
        setListSpot(null);
        setBuiltAt(fromPanel ? { x: tile.x, y: tile.y } : null);
        setSelected(tile);
      }
    }
  }

  const hint = placing
    ? hovered
      ? (placementProblem(map, city, placing, hovered.x, hovered.y)?.message ??
        [
          hasBonusAt(map, placing, hovered.x, hovered.y)
            ? `Tap to build here. ${BUILDINGS[placing].bonus?.text}`
            : `Tap to build your ${BUILDINGS[placing].name} here.`,
          previewLine(city, placing, hovered.x, hovered.y),
        ]
          .filter(Boolean)
          .join(" "))
      : `Tap a green tile to build your ${BUILDINGS[placing].name}. Esc to cancel.`
    : null;

  function tapMoment() {
    const moment = state.myMoment;
    if (moment)
      void run(
        { type: "tapMoment", payload: { startTick: moment.startTick } },
        "Thanks! A little bonus for your city.",
      );
  }

  // Only a running game takes actions (PLAYER_INTENTS in rules.ts); a
  // meeting, pause or the end stops any building being placed.
  const live = state.phase === "running";
  const [placingPhase, setPlacingPhase] = useState(state.phase);
  if (placingPhase !== state.phase) {
    setPlacingPhase(state.phase);
    if (!live) setPlacing(null);
  }

  const tips = useMemo(() => advise(state, city), [state, city]);
  const { ref: headerRef, insetTop } = usePortraitInset();
  const tutorial = useTutorial({ state, city, tab });
  const target = tutorial.step?.target;
  // Never during the first-day tutorial, and not while placing a building.
  const unlocks = useUnlocks({
    code,
    state,
    city,
    paused: Boolean(tutorial.step) || placing !== null,
  });

  function handleUnlock(card: Unlock) {
    unlocks.dismiss(card.id);
    const action = card.action;
    if (action.kind === "moment") {
      tapMoment();
    } else if (action.kind === "stat") {
      setStatRequest({ stat: action.stat });
    } else if (action.kind === "tile") {
      setListSpot(null);
      setSelected(map.tileAt(action.x, action.y) ?? null);
    } else {
      setSelected(null);
      setTab(action.tab);
      const section = action.section;
      // Scroll only the side panel: scrolling the section into view would
      // also move the page, which never scrolls.
      if (section)
        requestAnimationFrame(() => {
          const panelBox = document.getElementById("side-panel");
          const target = document.getElementById(section);
          if (!panelBox || !target) return;
          panelBox.scrollTo({
            top:
              target.getBoundingClientRect().top -
              panelBox.getBoundingClientRect().top +
              panelBox.scrollTop -
              12,
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
              .matches
              ? "auto"
              : "smooth",
          });
        });
    }
  }

  function handleTip(tip: Tip) {
    setSelected(null);
    if (tip.action?.build) {
      setTab("build");
      setPlacing(tip.action.build);
    } else if (tip.action?.tab) {
      setTab(tip.action.tab);
    }
  }

  const report =
    city.lastReport && city.lastReport.season > reportSeen
      ? city.lastReport
      : null;

  return (
    // The map beside the panels; on a screen taller than wide (an iPad held
    // upright) the panels sit under the map instead, so the map keeps its
    // full width.
    <main className="flex h-dvh w-full overflow-hidden bg-[#e4ede7] portrait:flex-col">
      <div
        className={cn(
          "relative min-h-0 min-w-0 flex-1 overflow-hidden",
          placing && "cursor-crosshair",
        )}
      >
        <WebGLBoundary
          fallback={
            <p className="grid h-full place-items-center p-6 text-center text-muted-foreground">
              This device can't show the 3D city. You can still play with the
              panels.
            </p>
          }
        >
          <Suspense fallback={null}>
            <WorldCanvas
              insetTop={insetTop}
              mode="interactive"
              mapId={state.mapId}
              cities={state.cities}
              commons={state.commons}
              tick={state.tick}
              // The camera marks each new season and each goal the city
              // completes (both only go up).
              beat={state.season * 100 + city.goals.length}
              season={state.season}
              // A small camera shake for each upgrade the city finishes (the
              // sum of levels only goes up when one lands).
              shake={city.buildings.reduce((sum, b) => sum + b.level - 1, 0)}
              events={state.events.map((event) => event.kind)}
              flood={latestFlood(game.events)}
              projects={state.projects}
              moment={state.myMoment}
              onMomentTap={tapMoment}
              myCityId={city.id}
              hovered={hovered}
              selected={selected}
              placementCells={placementCells}
              quarterTurns={quarterTurns}
              ambience={!muted}
              onTileHover={setHovered}
              onTileClick={handleTileClick}
            />
          </Suspense>
        </WebGLBoundary>
        <SeasonCard season={state.season} results={state.meetingResults} />
        <ProjectCard
          projects={state.projects}
          cities={state.cities}
          cityId={city.id}
        />

        <header
          ref={headerRef}
          // No taller than the map: on a short map (an iPad held upright)
          // the cards under the city strip shrink and scroll inside
          // themselves instead of running under the panels.
          className="pointer-events-none absolute inset-x-0 top-0 z-20 flex max-h-full flex-col items-start gap-2 p-3"
        >
          <div
            className={cn(
              panel,
              "pointer-events-auto inline-flex max-w-full shrink-0 flex-col gap-2.5 px-4 py-3",
              target === "hud" && "ring-4 ring-primary/60",
            )}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="flex items-center gap-2 text-lg font-semibold leading-6 tracking-tight">
                <span
                  className="size-3 rounded-full"
                  style={{ background: city.color }}
                  aria-hidden="true"
                />
                {city.name}
              </h1>
              <span className="text-sm text-muted-foreground tabular-nums">
                Season {state.season} · Day {state.tick}
                {state.speed > 1 ? ` · ×${state.speed}` : ""}
              </span>
              {state.events.length ? (
                <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">
                  {state.events
                    .map((e) =>
                      e.kind === "drought"
                        ? "☀️ Drought"
                        : e.kind === "festival"
                          ? "🎉 Festival"
                          : "🌊 Flood",
                    )
                    .join(" · ")}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setMuted(!muted);
                  setMutedState(!muted);
                }}
                className="-my-1 ml-auto grid place-items-center rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                aria-label={muted ? "Turn sound on" : "Turn sound off"}
                aria-pressed={!muted}
              >
                {muted ? (
                  <VolumeX className="size-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="size-4" aria-hidden="true" />
                )}
              </button>
              {game.status === "reconnecting" ? (
                <span className="flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">
                  <WifiOff className="size-3" aria-hidden="true" />{" "}
                  Reconnecting…
                </span>
              ) : null}
            </div>
            <StatBar
              city={city}
              phase={state.phase}
              onShowCity={() => {
                setSelected(null);
                setTab("city");
              }}
              openRequest={statRequest}
            >
              <DemandChip city={city} />
            </StatBar>
          </div>
          {tutorial.step && state.phase !== "ended" ? (
            <TutorialCard
              step={tutorial.step}
              number={tutorial.number}
              total={tutorial.total}
              state={state}
              city={city}
              tab={tab}
              onNext={tutorial.next}
              onSkip={tutorial.skip}
            />
          ) : (
            <>
              {unlocks.card ? (
                <UnlockCard
                  key={unlocks.card.id}
                  card={unlocks.card}
                  onAction={handleUnlock}
                  onDismiss={(card) => unlocks.dismiss(card.id)}
                />
              ) : null}
              {/* While a card shows, the advisor steps aside unless a
                  problem needs attention now. */}
              {state.phase === "running" &&
              !placing &&
              (!unlocks.card || tips[0]?.tone === "warn") ? (
                <AdvisorCard tips={tips} onAction={handleTip} />
              ) : null}
            </>
          )}
          <MomentButton
            moment={state.phase === "running" ? state.myMoment : null}
            tick={state.tick}
            speed={state.speed}
            onTap={tapMoment}
          />
          <PhaseCard game={state} city={city} />
        </header>

        {hint ? (
          <p className="pointer-events-none absolute inset-x-0 bottom-16 mx-auto w-fit max-w-[90%] rounded-full bg-foreground px-4 py-2 text-center text-sm font-semibold text-background">
            {hint}
          </p>
        ) : null}

        <div
          className={cn(
            panel,
            "absolute bottom-3 left-3 flex items-center gap-1 p-1",
          )}
        >
          <Button
            variant="ghost"
            className="size-9 p-0"
            onClick={() => setQuarterTurns((t) => t - 1)}
            aria-label="Turn map left (Q)"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            className="size-9 p-0"
            onClick={() => setQuarterTurns((t) => t + 1)}
            aria-label="Turn map right (E)"
          >
            <RotateCw className="size-4" aria-hidden="true" />
          </Button>
        </div>

        <NewsFeed
          variant="compact"
          news={state.news}
          cities={state.cities}
          className="absolute bottom-3 left-[6.5rem] right-3 w-auto"
        />

        {/* Under the Town Meeting and season report (z-40), so a message
            never covers what a student is reading there. */}
        <Toasts toasts={toasts} className="absolute inset-x-0 bottom-28 z-30" />
      </div>

      <aside className="flex w-[19rem] shrink-0 flex-col border-l bg-card landscape:lg:w-[22rem] portrait:h-[42%] portrait:w-full portrait:border-t portrait:border-l-0">
        {selected ? (
          <div className="overflow-y-auto overscroll-contain p-4">
            <TileDetails
              tile={selected}
              game={state}
              city={city}
              run={run}
              onClose={() => setSelected(null)}
            />
          </div>
        ) : (
          <>
            <div
              className="m-3 mb-0 grid grid-cols-5 gap-1 rounded-xl bg-secondary p-1"
              role="tablist"
              aria-label="Panels"
            >
              {TABS.map(({ id, label }) => (
                <button
                  key={id}
                  id={`panel-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  aria-controls="side-panel"
                  tabIndex={tab === id ? 0 : -1}
                  onClick={() => setTab(id)}
                  onKeyDown={(e) =>
                    moveChoice(
                      e,
                      TABS.map((t) => t.id),
                      tab,
                      setTab,
                    )
                  }
                  className={cn(
                    "relative rounded-lg py-1.5 text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    tab === id
                      ? "bg-card text-foreground shadow-[0_1px_2px_rgb(22_36_27/0.12)]"
                      : "text-muted-foreground hover:text-foreground",
                    ((target === "city-tab" && id === "city") ||
                      (target?.startsWith("build-") &&
                        id === "build" &&
                        tab !== "build")) &&
                      "animate-pulse ring-2 ring-primary",
                  )}
                >
                  {label}
                  {id === "trade" &&
                  state.offers.some(
                    (o) => o.to === city.id && o.status === "open",
                  ) ? (
                    <>
                      <span
                        className="absolute right-1.5 top-1.5 size-2 rounded-full bg-warn"
                        aria-hidden="true"
                      />
                      <span className="sr-only">, new offers</span>
                    </>
                  ) : null}
                </button>
              ))}
            </div>
            <div
              id="side-panel"
              className="flex-1 overflow-y-auto overscroll-contain p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              role="tabpanel"
              aria-labelledby={`panel-tab-${tab}`}
              tabIndex={0}
            >
              <h2 className="sr-only">
                {TABS.find((t) => t.id === tab)?.label}
              </h2>
              {tab === "build" ? (
                <>
                  <div id={UNLOCK_SECTIONS.land}>
                    <LandPanel city={city} live={live} run={run} />
                  </div>
                  {placing ? (
                    <SpotPicker
                      map={map}
                      city={city}
                      kind={placing}
                      onPlace={handleTileClick}
                    />
                  ) : null}
                  <BuildPanel
                    city={city}
                    live={live}
                    placing={placing}
                    highlight={
                      target === "build-farm"
                        ? "farm"
                        : target === "build-house"
                          ? "house"
                          : undefined
                    }
                    onPick={(kind) => {
                      setPlacing(kind);
                      setSelected(null);
                    }}
                  />
                  <MyBuildings
                    map={map}
                    city={city}
                    returnTo={
                      listSpot ??
                      (builtAt ? spotAt(city.buildings, builtAt) : null)
                    }
                    onReturned={() => {
                      setListSpot(null);
                      setBuiltAt(null);
                    }}
                    onOpen={(building, index) => {
                      setBuiltAt(null);
                      setListSpot({ id: building.id, index });
                      setSelected(map.tileAt(building.x, building.y) ?? null);
                    }}
                    onPreview={placing ? undefined : setHovered}
                  />
                </>
              ) : tab === "market" ? (
                <MarketPanel game={state} city={city} run={run} />
              ) : tab === "trade" ? (
                <TradePanel game={state} city={city} run={run} />
              ) : tab === "civic" ? (
                <div className="space-y-6">
                  <div id={UNLOCK_SECTIONS.research}>
                    <ResearchPanel game={state} city={city} run={run} />
                  </div>
                  <div id={UNLOCK_SECTIONS.projects}>
                    <ProjectsPanel game={state} city={city} run={run} />
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  <div id={UNLOCK_SECTIONS.policies}>
                    <PolicyPanel game={state} city={city} run={run} />
                  </div>
                  <CityPanel game={state} city={city} events={game.events} />
                </div>
              )}
            </div>
          </>
        )}
      </aside>

      {state.phase === "meeting" ? (
        <MeetingModal game={state} city={city} run={run} />
      ) : null}
      {report && state.phase !== "meeting" ? (
        <SeasonReportModal
          report={report}
          game={state}
          run={run}
          onClose={() => setReportSeen(report.season)}
        />
      ) : null}
      {burst ? <Confetti key={burst} /> : null}
    </main>
  );
}

// On a screen taller than wide, how much of the map the header (city strip,
// tutorial or advisor card) covers, so the camera can centre the city in
// the rest. 0 in landscape, where the panels sit beside the map.
function usePortraitInset() {
  const ref = useRef<HTMLElement>(null);
  const [insetTop, setInsetTop] = useState(0);
  useEffect(() => {
    const header = ref.current;
    if (!header || typeof ResizeObserver === "undefined") return;
    const portrait = window.matchMedia("(orientation: portrait)");
    const measure = () =>
      setInsetTop(portrait.matches ? Math.round(header.offsetHeight) : 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    portrait.addEventListener("change", measure);
    return () => {
      observer.disconnect();
      portrait.removeEventListener("change", measure);
    };
  }, []);
  return { ref, insetTop };
}
