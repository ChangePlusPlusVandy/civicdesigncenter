import { lazy, Suspense, useMemo, useState, type FormEvent } from "react";
import {
  Download,
  ExternalLink,
  LoaderCircle,
  Pause,
  Play,
  Square,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  EVENTS,
  MAP_IDS,
  getMap,
  GOODS,
  GOOD_INFO,
  POLICIES,
  SPEEDS,
  type CityId,
  type ClientIntent,
  type EventKind,
  type MapId,
  type PolicyId,
  type Projection,
} from "@cs/idle";
import { normalizeRoomCode } from "@cs/shared";
import { Button } from "@/components/ui/button";
import {
  createGame,
  downloadExport,
  type ExportFile,
} from "@/sandbox/game/api";
import {
  ContributionChips,
  Leaderboards,
  NatureHealth,
} from "@/sandbox/game/play/CityPanels";
import { QuickStart } from "@/sandbox/game/play/QuickStart";
import { ProjectsOverview } from "@/sandbox/game/ProjectsOverview";
import { ResearchOverview } from "@/sandbox/game/ResearchOverview";
import { loadSession, saveSession } from "@/sandbox/game/session";
import {
  COIN,
  describeEvent,
  happinessFace,
  surface,
} from "@/sandbox/game/format";
import { useToasts } from "@/sandbox/game/hooks";
import { Section, Toasts } from "@/sandbox/game/ui";
import { useGame, type GameConnection } from "@/sandbox/game/useGame";
import { moveChoice } from "@/lib/roving";
import { cn } from "@/lib/utils";
import { WebGLBoundary } from "@/world/WebGLBoundary";

const WorldCanvas = lazy(() =>
  import("@/world/WorldCanvas").then((module) => ({
    default: module.WorldCanvas,
  })),
);

const CITY_COUNTS = [2, 3, 4, 5];

export function TeachHomePage() {
  const navigate = useNavigate();
  const [cities, setCities] = useState(5);
  const [mapId, setMapId] = useState<MapId>("nashville");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setCreating(true);
    try {
      const game = await createGame(cities, mapId);
      saveSession({
        role: "teacher",
        code: game.code,
        token: game.teacherToken,
      });
      navigate(`/sandbox/teach/${game.code}`);
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Couldn't create a game.",
      );
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-14 sm:px-8 sm:py-20">
      <h1 className="text-5xl font-semibold tracking-[-0.04em]">
        Start a class game.
      </h1>
      <p className="mt-4 max-w-xl text-lg leading-8 text-muted-foreground">
        Students join with a code, get sorted into cities, and build together.
        You run the seasons, the Town Meetings and the surprises.
      </p>
      <form
        onSubmit={handleSubmit}
        className={cn(surface, "mt-10 space-y-5 p-6")}
      >
        <fieldset>
          <legend className="text-sm font-semibold">Which map?</legend>
          <div
            className="mt-3 grid gap-2 sm:grid-cols-2"
            role="radiogroup"
            aria-label="Which map?"
          >
            {MAP_IDS.map((id) => {
              const map = getMap(id);
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={mapId === id}
                  tabIndex={mapId === id ? 0 : -1}
                  onClick={() => setMapId(id)}
                  onKeyDown={(e) => moveChoice(e, MAP_IDS, mapId, setMapId)}
                  className={cn(
                    "rounded-xl border-2 p-3.5 text-left transition-colors",
                    mapId === id
                      ? "border-primary bg-primary/5"
                      : "border-border hover:bg-secondary",
                  )}
                >
                  <span className="font-semibold">{map.name}</span>
                  <span className="mt-1 block text-sm leading-5 text-muted-foreground">
                    {map.blurb}
                  </span>
                  <span className="mt-2 flex flex-wrap gap-1">
                    {map.cities.map((city) => (
                      <span
                        key={city.id}
                        className="flex items-center gap-1 rounded-md bg-secondary px-1.5 py-0.5 text-xs font-medium"
                      >
                        <span
                          className="size-2 rounded-full"
                          style={{ background: city.color }}
                        />
                        {city.name}
                      </span>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-semibold">How many cities?</legend>
          <p className="mt-1 text-sm text-muted-foreground">
            Aim for 3 to 6 students per city.
          </p>
          <div
            className="mt-3 flex gap-2"
            role="radiogroup"
            aria-label="How many cities?"
          >
            {CITY_COUNTS.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={cities === n}
                tabIndex={cities === n ? 0 : -1}
                onClick={() => setCities(n)}
                onKeyDown={(e) => moveChoice(e, CITY_COUNTS, cities, setCities)}
                className={cn(
                  "h-11 w-14 rounded-xl border-2 text-lg font-semibold tabular-nums transition-colors",
                  cities === n
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border hover:bg-secondary",
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </fieldset>
        {error ? (
          <p
            className="rounded-xl bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <Button type="submit" size="lg" disabled={creating}>
          {creating ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : null}
          Create game
        </Button>
      </form>
    </div>
  );
}

export function TeacherConsolePage() {
  const code = normalizeRoomCode(useParams().code) ?? "";
  const session = useMemo(
    () => (code ? loadSession(code, "teacher") : null),
    [code],
  );
  const auth = useMemo(
    () => (session ? { code, token: session.token } : null),
    [code, session],
  );
  const game = useGame(auth);

  if (!session) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6 text-center">
        <div className="max-w-sm">
          <h1 className="font-semibold text-3xl tracking-tight">
            This isn't your game on this device
          </h1>
          <p className="mt-3 text-muted-foreground">
            Open the console from the browser you created the game on, or start
            a new game.
          </p>
          <Button asChild className="mt-6">
            <Link to="/sandbox/teach">Start a new game</Link>
          </Button>
        </div>
      </main>
    );
  }
  if (game.status === "error") {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6 text-center">
        <p className="max-w-sm text-muted-foreground">{game.error}</p>
      </main>
    );
  }
  if (!game.state) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6 text-muted-foreground">
        Connecting…
      </main>
    );
  }
  return (
    <Console code={code} token={session.token} game={game} state={game.state} />
  );
}

const EXPORTS: { file: ExportFile; label: string; note: string }[] = [
  {
    file: "activity.csv",
    label: "Student activity",
    note: "What each student built, traded and voted (with names).",
  },
  {
    file: "reflections.csv",
    label: "Reflections",
    note: "Every answer, by season, city and student.",
  },
  {
    file: "cities.csv",
    label: "City trends",
    note: "People, happiness and pollution over time.",
  },
  {
    file: "events.csv",
    label: "Event log",
    note: "Every action, with anonymous student IDs, for research.",
  },
  {
    file: "all.json",
    label: "Everything (JSON)",
    note: "The whole game, for analysis tools.",
  },
];

function Console({
  code,
  token,
  game,
  state,
}: {
  code: string;
  token: string;
  game: GameConnection;
  state: Projection;
}) {
  const { toasts, push } = useToasts();
  const [policies, setPolicies] = useState<PolicyId[]>([]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const joinUrl = `${window.location.origin}/sandbox/join?code=${code}`;

  async function run(intent: ClientIntent) {
    const ack = await game.act(intent);
    if (!ack.ok) push(ack.message, "bad");
    return ack.ok;
  }

  const recent = game.events
    .filter((event) => event.outcome === "accepted")
    .slice(-8)
    .reverse();
  const players = state.roster ?? [];

  return (
    <div className="min-h-dvh bg-background">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b bg-card px-5 py-4">
        <h1 className="sr-only">Teacher console</h1>
        <div>
          <p className="text-xs text-muted-foreground">Join code</p>
          <p
            className="font-mono text-4xl font-semibold tracking-[0.12em]"
            data-testid="join-code"
          >
            {code}
          </p>
        </div>
        <div className="text-sm">
          <p className="text-muted-foreground">
            Students go to{" "}
            <span className="font-semibold text-foreground">
              {joinUrl.replace(/^https?:\/\//, "")}
            </span>
          </p>
          <p className="mt-1">
            <span className="font-semibold">{players.length}</span> students ·
            Season {state.season} · Day {state.tick} ·{" "}
            <span className="font-semibold capitalize">{state.phase}</span>
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {state.phase === "lobby" ? (
            <Button onClick={() => run({ type: "start" })}>
              <Play className="size-4" aria-hidden="true" /> Start game
            </Button>
          ) : state.phase === "running" ? (
            <Button variant="outline" onClick={() => run({ type: "pause" })}>
              <Pause className="size-4" aria-hidden="true" /> Pause
            </Button>
          ) : state.phase === "paused" ? (
            <Button onClick={() => run({ type: "resume" })}>
              <Play className="size-4" aria-hidden="true" /> Resume
            </Button>
          ) : null}
          <div
            className="flex rounded-xl bg-secondary p-1"
            role="radiogroup"
            aria-label="Speed"
          >
            {SPEEDS.map((speed) => (
              <button
                key={speed}
                type="button"
                role="radio"
                aria-checked={state.speed === speed}
                tabIndex={state.speed === speed ? 0 : -1}
                onClick={() => run({ type: "setSpeed", payload: { speed } })}
                onKeyDown={(e) =>
                  // Stops at ×1 and ×4: wrapping would turn the class from
                  // ×1 to ×4 on a press meant to slow it down.
                  moveChoice<number>(
                    e,
                    SPEEDS,
                    state.speed,
                    (next) =>
                      run({
                        type: "setSpeed",
                        payload: { speed: next as (typeof SPEEDS)[number] },
                      }),
                    { wrap: false },
                  )
                }
                className={cn(
                  "rounded-lg px-2.5 py-1 text-sm font-semibold tabular-nums",
                  state.speed === speed
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgb(22_36_27/0.12)]"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                ×{speed}
              </button>
            ))}
          </div>
          <Button asChild variant="ghost">
            <a
              href={`/sandbox/projector/${code}`}
              target="_blank"
              rel="noreferrer"
            >
              Projector <ExternalLink className="size-4" aria-hidden="true" />
            </a>
          </Button>
          <Button asChild variant="ghost">
            <a href={`/sandbox/debug/${code}`} target="_blank" rel="noreferrer">
              Debug
            </a>
          </Button>
          {state.phase !== "ended" ? (
            <Button
              variant="outline"
              className={cn(
                confirmEnd && "border-destructive text-destructive",
              )}
              onClick={async () => {
                if (!confirmEnd) return setConfirmEnd(true);
                await run({ type: "end" });
              }}
              onBlur={() => setConfirmEnd(false)}
            >
              <Square className="size-4" aria-hidden="true" />{" "}
              {confirmEnd ? "Click again to end" : "End game"}
            </Button>
          ) : null}
        </div>
      </header>

      <main className="grid gap-5 p-5 xl:grid-cols-[1fr_26rem]">
        <div className="space-y-5">
          {state.meetingResults.length < 2 ? (
            <QuickStart state={state} joinUrl={joinUrl} />
          ) : null}
          <section className={cn(surface, "overflow-x-auto p-4")}>
            <h2 className="mb-3 font-semibold">Cities</h2>
            <table className="w-full min-w-[46rem] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="pb-2 font-medium">City</th>
                  <th className="pb-2 font-medium">Students</th>
                  <th className="pb-2 pl-4 text-right font-medium">People</th>
                  <th className="pb-2 pl-4 text-right font-medium">Happy</th>
                  <th className="pb-2 pl-4 text-right font-medium">
                    Pollution
                  </th>
                  <th className="pb-2 pl-4 text-right font-medium">{COIN}</th>
                  {GOODS.map((good) => (
                    <th
                      key={good}
                      className="pb-2 pl-4 text-right font-medium"
                      title={GOOD_INFO[good].name}
                    >
                      {GOOD_INFO[good].icon}
                    </th>
                  ))}
                  <th className="pb-2 pl-4 text-right font-medium">
                    Buildings
                  </th>
                </tr>
              </thead>
              <tbody>
                {(state.allCities ?? []).map((city) => (
                  <tr key={city.id} className="border-t align-top">
                    <td className="py-2 font-semibold">
                      <span className="flex items-center gap-1.5">
                        <span
                          className="size-2.5 rounded-full"
                          style={{ background: city.color }}
                        />
                        {city.name}
                      </span>
                    </td>
                    <td className="py-2">
                      <ul className="space-y-1">
                        {players
                          .filter((p) => p.cityId === city.id)
                          .map((player) => (
                            <li
                              key={player.playerId}
                              className="flex flex-wrap items-center gap-1"
                            >
                              <span className="min-w-0 truncate font-medium">
                                {player.name}
                              </span>
                              <select
                                aria-label={`Move ${player.name}`}
                                value={player.cityId}
                                onChange={async (event) => {
                                  const ack = await game.admin({
                                    type: "movePlayer",
                                    playerId: player.playerId,
                                    cityId: event.target.value as CityId,
                                  });
                                  if (!ack.ok) push(ack.message, "bad");
                                }}
                                className="ml-auto h-7 rounded-lg border bg-card px-1 text-xs"
                              >
                                {(state.allCities ?? []).map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name.replace(" City", "")}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="rounded px-1 text-xs text-muted-foreground hover:text-destructive"
                                aria-label={`Remove ${player.name}`}
                                onClick={async () => {
                                  if (
                                    !window.confirm(
                                      `Remove ${player.name} from the game?`,
                                    )
                                  )
                                    return;
                                  const ack = await game.admin({
                                    type: "removePlayer",
                                    playerId: player.playerId,
                                  });
                                  if (!ack.ok) push(ack.message, "bad");
                                }}
                              >
                                ✕
                              </button>
                              <span className="w-full">
                                <ContributionChips
                                  contribution={player.contribution}
                                />
                              </span>
                            </li>
                          ))}
                      </ul>
                    </td>
                    <td className="py-2 pl-4 text-right tabular-nums">
                      {city.population}/{city.housing}
                    </td>
                    <td className="py-2 pl-4 text-right tabular-nums">
                      {happinessFace(city.happiness)}{" "}
                      {Math.round(city.happiness)}
                    </td>
                    <td
                      className={cn(
                        "py-2 pl-4 text-right tabular-nums",
                        city.pollution >= 8 && "font-semibold text-destructive",
                      )}
                    >
                      {city.pollution}
                    </td>
                    <td className="py-2 pl-4 text-right tabular-nums">
                      {Math.floor(city.coins)}
                    </td>
                    {GOODS.map((good) => (
                      <td
                        key={good}
                        className="py-2 pl-4 text-right tabular-nums"
                      >
                        {Math.floor(city.goods[good])}
                      </td>
                    ))}
                    <td className="py-2 pl-4 text-right tabular-nums">
                      {city.buildings.length}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section
            className={cn(surface, "h-[26rem] overflow-hidden")}
            aria-label="Map"
          >
            <WebGLBoundary>
              <Suspense fallback={null}>
                <WorldCanvas
                  mode="interactive"
                  mapId={state.mapId}
                  cities={state.cities}
                  commons={state.commons}
                  tick={state.tick}
                  projects={state.projects}
                />
              </Suspense>
            </WebGLBoundary>
          </section>
        </div>

        <div className="space-y-5">
          <section className={cn(surface, "space-y-3 p-4")}>
            <h2 className="font-semibold">Town Meeting</h2>
            {state.meeting ? (
              <>
                <ul className="space-y-2 text-sm">
                  {state.meeting.policyIds.map((id) => {
                    const votes = Object.values(state.meeting?.votes ?? {}).map(
                      (v) => v?.[id],
                    );
                    return (
                      <li key={id} className="rounded-lg border p-2">
                        <p className="font-semibold">{POLICIES[id].name}</p>
                        <p className="text-xs text-muted-foreground">
                          👍 {votes.filter((v) => v === true).length} · 👎{" "}
                          {votes.filter((v) => v === false).length}
                        </p>
                      </li>
                    );
                  })}
                </ul>
                <p className="text-xs text-muted-foreground">
                  {state.meeting.votedCities.length} of {state.cities.length}{" "}
                  cities have voted.
                </p>
                <Button
                  className="w-full"
                  onClick={() => run({ type: "closeMeeting" })}
                >
                  Close voting and end season {state.season}
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Pick 1–3 rules for cities to vote on. Production stops while
                  they decide.
                </p>
                <ul className="space-y-1.5">
                  {state.availablePolicies.map((id) => (
                    <li key={id}>
                      <label className="flex gap-2 rounded-lg border p-2 text-sm">
                        <input
                          type="checkbox"
                          checked={policies.includes(id)}
                          disabled={
                            !policies.includes(id) && policies.length >= 3
                          }
                          onChange={(event) =>
                            setPolicies((current) =>
                              event.target.checked
                                ? [...current, id]
                                : current.filter((p) => p !== id),
                            )
                          }
                          className="mt-0.5"
                        />
                        <span>
                          <span className="font-semibold">
                            {POLICIES[id].name}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {POLICIES[id].summary}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                <Button
                  className="w-full"
                  disabled={
                    !policies.length ||
                    (state.phase !== "running" && state.phase !== "paused")
                  }
                  onClick={async () => {
                    if (
                      await run({
                        type: "startMeeting",
                        payload: { policyIds: policies },
                      })
                    )
                      setPolicies([]);
                  }}
                >
                  Call a Town Meeting
                </Button>
              </>
            )}
          </section>

          <section className={cn(surface, "space-y-2 p-4")}>
            <h2 className="font-semibold">Surprise events</h2>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(EVENTS) as EventKind[]).map((kind) => (
                <Button
                  key={kind}
                  variant="outline"
                  className="h-auto flex-col py-2"
                  disabled={
                    state.phase !== "running" && state.phase !== "paused"
                  }
                  title={EVENTS[kind].summary}
                  onClick={() =>
                    run({ type: "triggerEvent", payload: { kind } })
                  }
                >
                  <span aria-hidden="true">
                    {kind === "drought"
                      ? "☀️"
                      : kind === "festival"
                        ? "🎉"
                        : "🌊"}
                  </span>
                  {EVENTS[kind].name}
                </Button>
              ))}
            </div>
          </section>

          <section className={cn(surface, "p-4")}>
            <Section title="Nature everyone shares">
              <NatureHealth game={state} />
            </Section>
          </section>

          <section className={cn(surface, "p-4")}>
            <Section title="Civic projects">
              <ProjectsOverview game={state} />
            </Section>
          </section>

          <section className={cn(surface, "p-4")}>
            <Section title="Research">
              <ResearchOverview game={state} />
            </Section>
          </section>

          <section className={cn(surface, "p-4")}>
            <Section title="Leaderboards">
              <Leaderboards game={state} />
            </Section>
          </section>

          <section className={cn(surface, "p-4")}>
            <Section title="Download class data">
              <ul className="space-y-1.5">
                {EXPORTS.map(({ file, label, note }) => (
                  <li key={file}>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await downloadExport(code, token, file);
                        } catch (error) {
                          push(
                            error instanceof Error
                              ? error.message
                              : "Download failed.",
                            "bad",
                          );
                        }
                      }}
                      className="flex w-full items-start gap-2 rounded-lg border p-2 text-left text-sm hover:bg-secondary"
                    >
                      <Download
                        className="mt-0.5 size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span>
                        <span className="font-semibold">{label}</span>
                        <span className="block text-xs text-muted-foreground">
                          {note}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          </section>

          <section className={cn(surface, "p-4")}>
            <Section title={`Reflections (${state.reflections.length})`}>
              {state.reflections.length ? (
                <ul className="max-h-72 space-y-2 overflow-y-auto text-sm">
                  {[...state.reflections].reverse().map((reflection) => {
                    const city = state.cities.find(
                      (c) => c.id === reflection.cityId,
                    );
                    return (
                      <li
                        key={reflection.id}
                        className="rounded-lg bg-secondary p-2"
                      >
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span
                            className="size-2 rounded-full"
                            style={{ background: city?.color }}
                          />
                          {reflection.author ?? "A student"} · {city?.name} ·
                          season {reflection.season}
                        </p>
                        <p className="mt-1">{reflection.text}</p>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Students answer a question on each season report. Their
                  answers show up here.
                </p>
              )}
            </Section>
          </section>

          <section className={cn(surface, "p-4")}>
            <Section title="What just happened">
              <ul className="space-y-1 text-xs">
                {recent.map((event) => (
                  <li key={event.seq} className="flex gap-2">
                    <span className="text-muted-foreground">
                      day {event.tick}
                    </span>
                    <span>
                      {event.city
                        ? `${state.cities.find((c) => c.id === event.city)?.name}: `
                        : ""}
                      {describeEvent(event, getMap(state.mapId))?.text ??
                        event.type.replace(/[._]/g, " ")}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          </section>
        </div>
      </main>
      <Toasts toasts={toasts} />
    </div>
  );
}
