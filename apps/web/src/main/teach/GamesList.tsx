import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Link } from "react-router-dom";
import type { GameSummary, MeResponse } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { getGames } from "../api";
import { PHASES } from "../look";

const date = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function GamesList({
  me,
  onNew,
  onSignOut,
}: {
  me: MeResponse;
  onNew: () => void;
  onSignOut: () => void;
}) {
  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [error, setError] = useState("");
  // Bumped by "Try again" to load the list once more.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    getGames().then(
      (r) => current && setGames(r.games),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-8 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Your games</h1>
        <Button size="lg" onClick={onNew}>
          <Plus className="size-5" aria-hidden="true" />
          New game
        </Button>
      </div>

      <div className="mt-5 overflow-x-auto rounded-2xl border bg-card">
        {games && games.length > 0 ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <Th>Code</Th>
                <Th>Scenario</Th>
                <Th>Phase</Th>
                <Th className="text-right">Players</Th>
                <Th>Created</Th>
                <Th>
                  <span className="sr-only">Open</span>
                </Th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {games.map((g) => (
                <tr key={g.gameId}>
                  <td className="px-4 py-2.5 text-base font-semibold tracking-wider">
                    {g.roomCode}
                  </td>
                  <td className="px-4 py-2.5">{g.scenarioName}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {PHASES[g.phase].name}
                    {g.paused && g.phase !== "ended" ? ", paused" : ""}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {g.players}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                    {date.format(new Date(g.createdAt))}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button asChild variant="outline">
                      <Link
                        to={`/teach/${g.gameId}`}
                        aria-label={`Open game ${g.roomCode}`}
                      >
                        Open
                      </Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="p-5">
            <p className="text-muted-foreground" role="status">
              {error ||
                (games
                  ? "No games yet. Make one and share its code with your class."
                  : "Loading your games…")}
            </p>
            {error ? (
              <Button
                variant="outline"
                className="mt-3"
                onClick={() => {
                  setError("");
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </Button>
            ) : null}
          </div>
        )}
      </div>

      <p className="mt-4 flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
        Signed in as {me.name} ({me.email})
        <Button variant="ghost" onClick={onSignOut}>
          Sign out
        </Button>
      </p>
    </div>
  );
}

function Th({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <th scope="col" className={`px-4 py-3 font-medium ${className}`}>
      {children}
    </th>
  );
}
