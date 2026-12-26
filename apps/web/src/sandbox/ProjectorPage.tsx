import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Volume2, VolumeX } from "lucide-react";
import { POLICIES, type PublicCity, type ResearchView } from "@cs/idle";
import { normalizeRoomCode } from "@cs/shared";
import { Leaderboards, NatureHealth } from "@/sandbox/game/play/CityPanels";
import { happinessFace, panel } from "@/sandbox/game/format";
import { Sparkline } from "@/sandbox/game/ui";
import { DebriefShow } from "@/sandbox/game/DebriefShow";
import { useDebrief } from "@/sandbox/game/useDebrief";
import { FinaleCard } from "@/sandbox/game/FinaleCard";
import { MeetingCard } from "@/sandbox/game/MeetingCard";
import { isMuted, setMuted, unlockOnGesture } from "@/lib/sound";
import { NewsFeed } from "@/sandbox/game/play/NewsFeed";
import { PolicyBadges } from "@/sandbox/game/play/PolicyPanel";
import { ProjectCard } from "@/sandbox/game/ProjectCard";
import { researchFor, researchPath } from "@/sandbox/game/research";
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
  const visiting = useTour(state?.cities ?? [], state?.phase === "running");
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
  // The story of our valley, once the game ends (DebriefShow.tsx).
  const debrief = useDebrief(state, sawPlay);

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
  const story = debrief.showing ? state.story : null;
  const joinHost = `${window.location.host}/sandbox/join`;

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
              beat={state.season}
              season={state.season}
              finale={state.phase === "ended"}
              events={state.events.map((event) => event.kind)}
              flood={latestFlood(events)}
              visit={story ? debrief.shot : (visiting?.id ?? null)}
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
        <ProjectCard projects={state.projects} cities={state.cities} sound />
        {story ? (
          <DebriefShow game={state} story={story} debrief={debrief} />
        ) : null}
        {state.phase === "ended" && !story ? (
          <FinaleCard
            season={state.season}
            boards={state.leaderboards}
            cities={state.cities}
            // The debrief plays the finale's sting when it starts.
            fanfare={sawPlay && state.debrief.plays === 0}
          />
        ) : null}
        {visiting && !story ? (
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
            Season {state.season} · Day {state.tick}
            {state.phase === "paused"
              ? " · Paused"
              : state.phase === "ended"
                ? " · Game over"
                : ""}
          </p>
        </div>
        {story ? null : (
          <NewsFeed
            variant="projector"
            news={state.news}
            cities={state.cities}
            className="absolute right-4 top-4 w-[min(40rem,55%)]"
          />
        )}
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

      {/* The debrief takes the whole screen. */}
      <aside
        hidden={Boolean(story)}
        className="flex w-[26rem] shrink-0 flex-col gap-4 overflow-y-auto border-l bg-card p-5 portrait:h-[45%] portrait:w-full portrait:border-t portrait:border-l-0"
      >
        {state.phase === "lobby" || state.phase === "running" ? (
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
                <span className="ml-auto flex gap-4 tabular-nums">
                  <span title="People">👥 {city.population}</span>
                  <span title="Happiness">
                    {happinessFace(city.happiness)} {city.happiness}
                  </span>
                </span>
                <CityChoices
                  city={city}
                  research={researchFor(state.research, city.id)}
                />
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

// Under each city in the projector's list: its research path and its own
// policies, both public (IDLE-PROTOTYPE §Research, §City policies), at a
// size the back of the room can read.
function CityChoices({
  city,
  research,
}: {
  city: PublicCity;
  research: ResearchView;
}) {
  const path = researchPath(research);
  const studied = path.learned.length > 0 || path.studying !== null;
  if (!studied && !city.policies.length) return null;
  return (
    <div className="w-full space-y-1 pl-6" data-testid="city-choices">
      {studied ? (
        <p className="flex flex-wrap items-baseline gap-x-1.5 text-base leading-6">
          <span className="font-semibold">
            <span aria-hidden="true">🔬 </span>
            {path.branch ?? "Research"}:
          </span>
          {path.learned.map((idea, index) => (
            <span key={idea.name} className="whitespace-nowrap">
              {index ? (
                <span className="text-muted-foreground" aria-hidden="true">
                  ›{" "}
                </span>
              ) : null}
              <span aria-hidden="true">{idea.icon}</span> {idea.name}
            </span>
          ))}
          {path.studying ? (
            <span className="whitespace-nowrap text-muted-foreground">
              {path.learned.length ? <span aria-hidden="true">› </span> : null}
              studying <span aria-hidden="true">{path.studying.icon}</span>{" "}
              {path.studying.name}
            </span>
          ) : null}
        </p>
      ) : null}
      <PolicyBadges city={city} large />
    </div>
  );
}
