import type { GameDetails } from "@cs/shared";
import { Players } from "./Players";
import type { TabProps } from "./types";

// Before the start only two things matter: the code and who is in.
export function Lobby({ live, act, game }: TabProps & { game: GameDetails }) {
  return (
    <main className="mx-auto grid w-full max-w-[88rem] flex-1 content-start gap-4 p-4 lg:min-h-0 lg:grid-cols-[19rem_minmax(0,1fr)] lg:overflow-y-auto">
      <section
        aria-label="How students join"
        className="h-fit rounded-2xl border bg-card p-5 text-center"
      >
        <p className="text-muted-foreground">
          Students open{" "}
          <strong className="font-semibold break-all text-foreground">
            {window.location.host}/join
          </strong>{" "}
          and enter
        </p>
        <p className="mt-2 text-6xl font-semibold tracking-wider lg:text-5xl">
          {live.room.roomCode}
        </p>
        <p className="mt-4 border-t pt-4 text-sm leading-6 text-muted-foreground">
          {game.scenarioName}, {live.scenario.cities.length} cities. Every
          player needs a team before they can play.
        </p>
      </section>
      <Players live={live} act={act} wide />
    </main>
  );
}
