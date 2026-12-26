import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Volume2, VolumeX } from "lucide-react";
import { getMap, POLICIES } from "@cs/idle";
import { normalizeRoomCode } from "@cs/shared";
import { Leaderboards, NatureHealth } from "@/sandbox/game/play/CityPanels";
import { happinessFace, panel } from "@/sandbox/game/format";
import { Sparkline } from "@/sandbox/game/ui";
import { FinaleCard } from "@/sandbox/game/FinaleCard";
import { MeetingCard } from "@/sandbox/game/MeetingCard";
import { isMuted, setMuted, unlockOnGesture } from "@/lib/sound";
import { NewsFeed } from "@/sandbox/game/play/NewsFeed";
import { PolicyBadges } from "@/sandbox/game/play/PolicyPanel";
import { ProjectCard } from "@/sandbox/game/ProjectCard";
import { KickoffCard, LobbyCard } from "@/sandbox/game/ProjectorLobby";
import { useKickoff } from "@/sandbox/game/useKickoff";
import {
  joinedText,
  lobbyIntro,
  lobbyNotes,
  totalJoined,
} from "@/sandbox/game/lobby";
import { Pop } from "@/components/Pop";
import { SeasonCard } from "@/sandbox/game/SeasonCard";
import { tourCaption } from "@/sandbox/game/tour";
import { useTour } from "@/sandbox/game/useTour";
import { useGame } from "@/sandbox/game/useGame";
import { cn } from "@/lib/utils";
import { latestFlood } from "@/world/flood";
import { WebGLBoundary } from "@/world/WebGLBoundary";

const WorldCanvas = lazy(() =>
  import("@/world/WorldCanvas").then((module) => ({
    default: module.WorldCanvas,
  })),
);

// The whole-class screen. Public information only: no coins or goods.
export function ProjectorPage() {
  const code = normalizeRoomCode(useParams().code) ?? "";
  const auth = useMemo(
    () => (code ? { code, role: "projector" as const } : null),
    [code],
  );
  const { state, error, events } = useGame(auth);
  const lobby = state?.phase === "lobby";
  // The game just began here: the camera glides from the lobby onto the
  // map and plays the season beat with a title card; the tour waits.
  const kickoff = useKickoff(state?.phase);
  const visiting = useTour(
    state?.cities ?? [],
    state?.phase === "running" && !kickoff,
  );
  // How much of the map the join card covers, for the lobby's framing.
  const [cardHeight, setCardHeight] = useState(0);
  const cities = state?.cities;
  const lobbyView = useMemo(() => {
    if (!lobby || !cities) return null;
    const notes = lobbyNotes(cities);
    return {
      insetBottom: cardHeight,
      notes: Object.fromEntries(
        cities.map((city) => [
          city.id,
          { text: notes[city.id] ?? "", value: city.playerCount },
        ]),
      ),
    };
  }, [lobby, cities, cardHeight]);
  // Whether this page saw the game before it ended (for the finale's fanfare).
  const [sawPlay, setSawPlay] = useState(false);
  const [muted, setMutedState] = useState(isMuted);
  // Browsers hold sound until the page is clicked, tapped or typed on. Any
  // gesture on the projector allows its stings, as on the main game's
  // projector (REQ-038).
  useEffect(() => unlockOnGesture(window), []);
  useEffect(() => {
    if (state && state.phase !== "ended") setSawPlay(true);
  }, [state]);

  if (error) {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-xl text-muted-foreground">
        {error}
      </main>
    );
  }
  if (!state) {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-xl text-muted-foreground">
        Connecting…
      </main>
    );
  }

  const lastResult = state.meetingResults.at(-1);
  const joinHost = `${window.location.host}/sandbox/join`;
  const map = getMap(state.mapId);

  return (
    // An upright screen (an iPad mirrored to the board) puts the panel under
    // the map.
    <main className="flex h-dvh w-full overflow-hidden bg-[#e4ede7] portrait:flex-col">
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <WebGLBoundary>
          <Suspense fallback={null}>
            <WorldCanvas
              mode="interactive"
              mapId={state.mapId}
              cities={state.cities}
              commons={state.commons}
              tick={state.tick}
              // The kickoff marks the start with the season beat too.
              beat={state.season + (kickoff ? 1 : 0)}
              season={state.season}
              finale={state.phase === "ended"}
              events={state.events.map((event) => event.kind)}
              flood={latestFlood(events)}
              visit={visiting?.id ?? null}
              lobby={lobbyView}
              ambience={!muted}
              projects={state.projects}
            />
          </Suspense>
        </WebGLBoundary>
        <SeasonCard
          season={state.season}
          results={state.meetingResults}
          sound
        />
        <MeetingCard ballot={state.meeting?.policyIds ?? null} />
        <KickoffCard on={kickoff} />
        <LobbyCard
          open={lobby}
          code={code}
          joinAddress={joinHost}
          intro={lobbyIntro(map)}
          total={totalJoined(state.cities)}
          onHeight={setCardHeight}
        />
        <ProjectCard projects={state.projects} cities={state.cities} sound />
        {state.phase === "ended" ? (
          <FinaleCard
            season={state.season}
            boards={state.leaderboards}
            cities={state.cities}
            fanfare={sawPlay}
          />
        ) : null}
        {visiting ? (
          <p
            key={visiting.id}
            className={cn(
              panel,
              "animate-toast-in absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-3 px-5 py-2.5 text-xl font-semibold whitespace-nowrap",
            )}
          >
            <span
              className="size-3.5 rounded-full"
              style={{ background: visiting.color }}
              aria-hidden="true"
            />
            {tourCaption(visiting)}
          </p>
        ) : null}
        <div className={cn(panel, "absolute left-4 top-4 px-5 py-3")}>
          <div className="flex items-center gap-3">
            <h1 className="font-semibold text-3xl tracking-tight">
              City Settlers
            </h1>
            <button
              type="button"
              onClick={() => {
                setMuted(!muted);
                setMutedState(!muted);
              }}
              className="ml-auto rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
              aria-label={muted ? "Turn sound on" : "Turn sound off"}
              aria-pressed={!muted}
            >
              {muted ? (
                <VolumeX className="size-5" aria-hidden="true" />
              ) : (
                <Volume2 className="size-5" aria-hidden="true" />
              )}
            </button>
          </div>
          <p className="text-lg font-semibold text-muted-foreground">
            {lobby
              ? "Waiting for the teacher to start"
              : `Season ${state.season} · Day ${state.tick}`}
            {state.phase === "paused"
              ? " · Paused"
              : state.phase === "ended"
                ? " · Game over"
                : ""}
          </p>
        </div>
        <NewsFeed
          variant="projector"
          news={state.news}
          cities={state.cities}
          className="absolute right-4 top-4 w-[min(40rem,55%)]"
        />
        {state.events.length ? (
          <div className="absolute inset-x-0 bottom-6 flex justify-center">
            <p className={cn(panel, "px-6 py-3 text-2xl font-semibold")}>
              {state.events
                .map((e) =>
                  e.kind === "drought"
                    ? "☀️ Drought!"
                    : e.kind === "festival"
                      ? "🎉 Festival!"
                      : "🌊 Flood!",
                )
                .join("  ")}
            </p>
          </div>
        ) : null}
      </div>

      <aside className="flex w-[26rem] shrink-0 flex-col gap-4 overflow-y-auto border-l bg-card p-5 portrait:h-[45%] portrait:w-full portrait:border-t portrait:border-l-0">
        {/* In the lobby the join card over the map holds the code. */}
        {state.phase === "running" ? (
          <section className="rounded-2xl bg-primary p-4 text-primary-foreground">
            <p className="text-base font-medium">Join at {joinHost}</p>
            <p
              className="font-mono text-5xl font-semibold tracking-[0.12em]"
              data-testid="projector-code"
            >
              {code}
            </p>
          </section>
        ) : null}

        {state.meeting ? (
          <section className="rounded-2xl p-4 ring-2 ring-primary">
            <h2 className="text-2xl font-semibold">🏛️ Town Meeting</h2>
            <ul className="mt-3 space-y-2">
              {state.meeting.policyIds.map((id) => (
                <li key={id}>
                  <p className="text-lg font-semibold">{POLICIES[id].name}</p>
                  <p className="text-sm text-muted-foreground">
                    {POLICIES[id].summary}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm font-semibold">
              Voted: {state.meeting.votedCities.length} of {state.cities.length}{" "}
              cities
            </p>
          </section>
        ) : lastResult ? (
          <section className="rounded-2xl border p-4">
            <h2 className="font-semibold">Season {lastResult.season} vote</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {Object.entries(lastResult.tally).map(([id, tally]) => (
                <li key={id} className="flex justify-between">
                  <span>
                    {lastResult.passed.includes(id as never) ? "✅" : "❌"}{" "}
                    {POLICIES[id as keyof typeof POLICIES].name}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {tally?.yes}–{tally?.no}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section>
          <h2 className="mb-2 text-lg font-semibold">Cities</h2>
          <ul className="divide-y text-lg">
            {state.cities.map((city) => (
              <li
                key={city.id}
                className="flex flex-wrap items-center gap-x-2.5 gap-y-1 py-2"
              >
                <span
                  className="size-3.5 rounded-full"
                  style={{ background: city.color }}
                  aria-hidden="true"
                />
                <span className="font-semibold">{city.name}</span>
                {lobby ? (
                  <span className="ml-auto font-semibold tabular-nums">
                    <Pop value={city.playerCount}>
                      {joinedText(city.playerCount)}
                    </Pop>
                  </span>
                ) : (
                  <span className="ml-auto flex gap-4 tabular-nums">
                    <span title="People">👥 {city.population}</span>
                    <span title="Happiness">
                      {happinessFace(city.happiness)} {city.happiness}
                    </span>
                  </span>
                )}
                <PolicyBadges city={city} className="w-full pl-6" />
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold">Nature we share</h2>
          <NatureHealth game={state} />
          <div className="mt-3">
            <Sparkline
              label="Region health over time"
              values={state.regionHistory.map((h) => h.health)}
              suffix="%"
            />
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold">Leaderboards</h2>
          <Leaderboards game={state} level={3} />
        </section>
      </aside>
    </main>
  );
}
