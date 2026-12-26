import type { TeamProjection } from "@cs/engine";
import { icon, num } from "../look";
import { Panel } from "../ui";
import type { Live } from "../useRoom";
import { classOutcome, giftText, ranText, recapRounds, wonText } from "./recap";

// REQ-073: once the game has ended, the team's own choices round by round,
// and what happened to the nature beside it across the class, for the
// discussion the projector's debrief leads.
export function CityRecap({
  live: { scenario, state },
}: {
  live: Live<TeamProjection>;
}) {
  if (!state.recap || !state.cityId) return null;
  const outcome = classOutcome(scenario, state.recap);
  const rounds = recapRounds(scenario, state.recap, state.gifts, state.cityId);
  return (
    <Panel title="Your city, round by round">
      {outcome.length > 0 ? (
        <div className="mb-3 rounded-xl bg-secondary px-3 py-2 text-sm leading-6">
          <p className="font-semibold">Across the class</p>
          <ul className="list-disc pl-5">
            {outcome.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {rounds.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No round finished before the game ended.
        </p>
      ) : (
        <ol className="flex flex-col divide-y">
          {rounds.map((r) => (
            <li key={r.round} className="py-2 text-sm leading-6">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 className="font-semibold">Round {r.round}</h3>
                <p className="flex gap-3 text-muted-foreground tabular-nums">
                  <span>
                    <span aria-hidden="true">{icon("population")}</span>
                    <span className="sr-only">People</span>{" "}
                    {num(r.stats.population)}
                  </span>
                  <span>
                    <span aria-hidden="true">{icon("happiness")}</span>
                    <span className="sr-only">Happiness</span>{" "}
                    {num(r.stats.happiness)}
                  </span>
                  <span>
                    <span aria-hidden="true">{icon("pollution")}</span>
                    <span className="sr-only">Pollution</span>{" "}
                    {num(r.stats.pollution)}
                  </span>
                </p>
              </div>
              <ul>
                {[
                  wonText(r.won),
                  ranText(r),
                  r.took.length > 0 ? `Took ${r.took.join(", ")}` : null,
                  giftText(r),
                ]
                  .filter((line): line is string => line !== null)
                  .map((line) => (
                    <li key={line}>{line}</li>
                  ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
