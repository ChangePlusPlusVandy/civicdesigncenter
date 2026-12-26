import type { LotResult, TeamProjection } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { cn } from "@/lib/utils";
import { buildingName, cityName, icon, num, resourceName } from "../look";
import { Panel } from "../ui";
import type { Live } from "../useRoom";

// RULE-054, RULE-055: how each lot of the last auction ended, with the team's
// own wins marked "Yours" (REQ-028). Renders its live region even when empty,
// so the results are announced when they arrive.
export function LotResults({
  live: { scenario, state },
}: {
  live: Live<TeamProjection>;
}) {
  return (
    <div aria-live="polite" className="empty:sr-only">
      {state.lotResults.length > 0 ? (
        <Panel title="Auction results">
          <ul className="divide-y text-sm leading-6">
            {state.lotResults.map((r) => {
              const ours = r.result === "won" && r.city === state.cityId;
              return (
                <li
                  key={r.id}
                  className={cn(
                    "flex flex-wrap justify-between gap-x-4 py-1.5",
                    // The team's own wins stand out (REQ-028).
                    ours && "-mx-2 rounded-md bg-positive/10 px-2",
                  )}
                >
                  <span className="font-semibold">
                    <span aria-hidden="true">{icon(r.buildingType)}</span>{" "}
                    {buildingName(scenario, r.buildingType)}
                    {ours ? (
                      // The outcome already says "You won it" to screen readers.
                      <span
                        aria-hidden="true"
                        className="ml-2 rounded-full bg-positive px-2 py-0.5 align-middle text-xs text-white"
                      >
                        Yours
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      ours
                        ? "font-semibold text-positive"
                        : "text-muted-foreground",
                    )}
                  >
                    {outcome(scenario, state.cityId, r)}
                  </span>
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

function outcome(scenario: Scenario, us: string | null, r: LotResult): string {
  const paid = (n: number) =>
    `${num(n)} ${resourceName(scenario, r.resource).toLowerCase()}`;
  switch (r.result) {
    case "won":
      return r.city === us
        ? `✓ You won it for ${paid(r.amount)}`
        : `${cityName(scenario, r.city)} won it for ${paid(r.amount)}`;
    case "tie": {
      const cities = r.tiedCities.map((id) =>
        id === us ? "you" : cityName(scenario, id),
      );
      return `Tie: ${cities.join(" and ")}. Each paid ${paid(r.cost)}`;
    }
    case "no_bids":
      return "No bids";
  }
}
