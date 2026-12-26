// REQ-006: the teacher's console for one game.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { TeacherProjection } from "@cs/engine";
import type { GameDetails } from "@cs/shared";
import { getGame, RequestError } from "../api";
import { FullMessage, Notices } from "../ui";
import { useNotices } from "../useNotices";
import { useRoom } from "../useRoom";
import { ActivityTab } from "./console/ActivityTab";
import { AuctionTab } from "./console/AuctionTab";
import { CitiesTab } from "./console/CitiesTab";
import { DebriefTab } from "./console/DebriefTab";
import { DebugTab } from "./console/DebugTab";
import { Header } from "./console/Header";
import { Lobby } from "./console/Lobby";
import { MapTab } from "./console/MapTab";
import { NatureTab } from "./console/NatureTab";
import { Players } from "./console/Players";
import { Tabs } from "./console/Tabs";
import { ToolsTab } from "./console/ToolsTab";

const TABS = [
  // Only once the game has ended (REQ-072).
  { id: "debrief", name: "Debrief" },
  { id: "players", name: "Players" },
  { id: "cities", name: "Cities" },
  { id: "auction", name: "Auction" },
  { id: "map", name: "Map" },
  { id: "nature", name: "Nature" },
  { id: "activity", name: "Activity" },
  { id: "tools", name: "Tools" },
  { id: "debug", name: "Debug" },
] as const;
type TabId = (typeof TABS)[number]["id"];

// Tailwind's `lg`: from here the players have their own column.
const wide = window.matchMedia("(min-width: 64rem)");
const watchWide = (onChange: () => void) => {
  wide.addEventListener("change", onChange);
  return () => wide.removeEventListener("change", onChange);
};
const isWideNow = () => wide.matches;

const toGames = (
  <Link
    to="/teach"
    className="font-semibold text-primary underline underline-offset-4"
  >
    Back to your games
  </Link>
);

export function ConsolePage() {
  const { gameId } = useParams();
  const id = Number(gameId);
  return Number.isInteger(id) && id > 0 ? (
    <OpenGame key={id} gameId={id} />
  ) : (
    <NotFound />
  );
}

function NotFound() {
  return (
    <FullMessage title="Game not found">
      <p>It doesn't exist, or it belongs to another teacher.</p>
      <p className="mt-3">{toGames}</p>
    </FullMessage>
  );
}

function OpenGame({ gameId }: { gameId: number }) {
  const navigate = useNavigate();
  const [game, setGame] = useState<GameDetails | null>(null);
  const [error, setError] = useState<RequestError | null>(null);

  useEffect(() => {
    let current = true;
    getGame(gameId).then(
      (g) => current && setGame(g),
      (e: RequestError) => {
        if (!current) return;
        if (e.status === 401) navigate("/teach", { replace: true });
        else setError(e);
      },
    );
    return () => {
      current = false;
    };
  }, [gameId, navigate]);

  if (error?.status === 404 || error?.status === 403) return <NotFound />;
  if (error) {
    return (
      <FullMessage title="Can't open this game">
        <p>{error.message}</p>
        <p className="mt-3">{toGames}</p>
      </FullMessage>
    );
  }
  if (!game) return <FullMessage title="Opening the game…" />;
  return <Console game={game} />;
}

export function Console({ game }: { game: GameDetails }) {
  const auth = useMemo(() => ({ teacherGameId: game.gameId }), [game.gameId]);
  const { live, connected, error, send } = useRoom<TeacherProjection>(auth);
  const { notices, notify, dismiss, act } = useNotices(send);
  // Null until the teacher picks one; the ended game opens on its debrief.
  const [tab, setTab] = useState<TabId | null>(null);
  // On by default: teachers often mirror this screen (RULE-053).
  const [hideBids, setHideBids] = useState(true);
  const isWide = useSyncExternalStore(watchWide, isWideNow, isWideNow);

  if (error === "UNAUTHORIZED") {
    return (
      <FullMessage title="You're signed out">
        <p>Sign in again to run this game.</p>
        <p className="mt-3">{toGames}</p>
      </FullMessage>
    );
  }
  if (!live) {
    // As on the city and projector pages: say so when the server can't be
    // reached, instead of waiting without a word (REQ-105).
    return (
      <FullMessage title="Connecting to the game…">
        <p role="status">
          {error ? "We can't reach the game yet. Trying again." : null}
        </p>
      </FullMessage>
    );
  }

  const ended = live.state.phase === "ended";
  const tabs = TABS.filter(
    (t) => !(isWide && t.id === "players") && (ended || t.id !== "debrief"),
  );
  const active =
    tab && tabs.some((t) => t.id === tab) ? tab : ended ? "debrief" : "cities";
  const parts = { live, act };

  return (
    <div className="flex min-h-dvh flex-col bg-background lg:h-dvh">
      <Notices notices={notices} onDismiss={dismiss} />
      <Header {...parts} game={game} connected={connected} />
      {live.state.phase === "lobby" ? (
        <Lobby {...parts} game={game} />
      ) : (
        <main className="grid flex-1 lg:min-h-0 lg:grid-cols-[18rem_minmax(0,1fr)]">
          {isWide ? (
            <div className="overflow-y-auto border-r p-3">
              <Players {...parts} />
            </div>
          ) : null}
          <div className="flex min-w-0 flex-col lg:min-h-0">
            <Tabs tabs={tabs} active={active} onChange={setTab} />
            <div
              role="tabpanel"
              id="tab-panel"
              aria-labelledby={`tab-${active}`}
              className="flex-1 p-3 sm:p-4 lg:overflow-y-auto"
            >
              {active === "debrief" ? (
                <DebriefTab {...parts} connected={connected} />
              ) : null}
              {active === "players" ? <Players {...parts} wide /> : null}
              {active === "cities" ? <CitiesTab {...parts} /> : null}
              {active === "auction" ? (
                <AuctionTab
                  {...parts}
                  hideBids={hideBids}
                  onHideBids={setHideBids}
                />
              ) : null}
              {active === "map" ? <MapTab {...parts} /> : null}
              {active === "nature" ? <NatureTab {...parts} /> : null}
              {active === "activity" ? (
                <ActivityTab
                  live={live}
                  gameId={game.gameId}
                  hideBids={hideBids}
                />
              ) : null}
              {active === "tools" ? (
                <ToolsTab {...parts} game={game} notify={notify} />
              ) : null}
              {active === "debug" ? (
                <DebugTab
                  live={live}
                  gameId={game.gameId}
                  hideBids={hideBids}
                  onHideBids={setHideBids}
                />
              ) : null}
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
