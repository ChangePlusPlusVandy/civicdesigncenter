import { useState } from "react";
import {
  RESEARCH,
  RESEARCH_BRANCHES,
  RESEARCH_IDS,
  RESEARCH_MIN_PEOPLE,
  closesBranch,
  researchProblem,
  type PrivateCity,
  type Projection,
  type ResearchBranch,
  type ResearchId,
} from "@cs/idle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { COIN } from "../format";
import { branchLabel, researchFor } from "../research";
import { Section } from "../ui";
import type { Run } from "./BuildPanel";

const BRANCHES: ResearchBranch[] = ["green", "industry", "civic"];

// Research, in the Civic tab: three short branches of ideas, studied one at a
// time. Every city's choices are listed for everyone.
export function ResearchPanel({
  game,
  city,
  run,
}: {
  game: Projection;
  city: PrivateCity;
  run: Run;
}) {
  const mine = researchFor(game.research, city.id);
  // The same check the server runs, from what this city can see.
  const state = {
    policies: game.policies,
    research: { [city.id]: { done: mine.done, current: mine.current } },
  };
  return (
    <Section title="Research">
      <p className="mb-3 text-sm text-muted-foreground">
        {city.population < RESEARCH_MIN_PEOPLE
          ? `Research opens when your city has ${RESEARCH_MIN_PEOPLE} people.`
          : mine.current
            ? `Studying ${RESEARCH[mine.current.id].name}: done on day ${mine.current.doneTick}.`
            : "Study one idea at a time. From tier 2, Green growth and Heavy industry rule each other out."}
      </p>
      <div className="space-y-3">
        {BRANCHES.map((branch) => (
          <div key={branch}>
            <h4 className="text-sm font-semibold">
              {RESEARCH_BRANCHES[branch].name}
            </h4>
            <p className="mb-1.5 text-xs text-muted-foreground">
              {RESEARCH_BRANCHES[branch].blurb}
            </p>
            <ol className="space-y-1.5">
              {RESEARCH_IDS.filter((id) => RESEARCH[id].branch === branch).map(
                (id) => (
                  <Idea
                    key={id}
                    id={id}
                    done={mine.done.includes(id)}
                    studying={mine.current?.id === id}
                    // While a study runs, the line above says so once.
                    problem={
                      mine.current ? "" : researchProblem(state, city, id)
                    }
                    closes={closesBranch(mine, id)}
                    coins={city.coins}
                    run={run}
                  />
                ),
              )}
            </ol>
          </div>
        ))}
      </div>
      <h4 className="mt-4 mb-1 text-sm font-semibold">
        What other cities chose
      </h4>
      <ul className="space-y-1 text-xs">
        {game.research
          .filter((r) => r.cityId !== city.id)
          .map((r) => (
            <li key={r.cityId} className="flex justify-between gap-2">
              <span className="font-semibold">
                {game.cities.find((c) => c.id === r.cityId)?.name}
              </span>
              <span className="text-right text-muted-foreground">
                {branchLabel(r)}
              </span>
            </li>
          ))}
      </ul>
    </Section>
  );
}

function Idea({
  id,
  done,
  studying,
  problem,
  closes,
  coins,
  run,
}: {
  id: ResearchId;
  done: boolean;
  studying: boolean;
  problem: string | null;
  // The rival branch studying this closes for good, if any.
  closes: ResearchBranch | null;
  coins: number;
  run: Run;
}) {
  const def = RESEARCH[id];
  const [confirming, setConfirming] = useState(false);
  const status = done ? "Learned" : studying ? "Studying…" : null;
  return (
    <li
      className={cn(
        "rounded-xl border p-2.5",
        done && "border-primary/40 bg-primary/5",
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">
          <span aria-hidden="true" className="mr-1">
            {def.icon}
          </span>
          {def.name}
          <span className="ml-1.5 text-xs font-normal text-muted-foreground">
            Tier {def.tier}
          </span>
        </p>
        {status ? (
          <span className="text-xs font-semibold text-primary">{status}</span>
        ) : null}
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">{def.effect}</p>
      {!status && problem !== "" ? (
        problem ? (
          <p className="mt-1 text-xs text-muted-foreground">{problem}</p>
        ) : (
          <Button
            variant="outline"
            className={cn(
              "mt-1.5 h-auto min-h-9 whitespace-normal text-left",
              confirming && "border-destructive text-destructive",
            )}
            disabled={coins < def.cost}
            onClick={() => {
              if (closes && !confirming) {
                setConfirming(true);
                return;
              }
              setConfirming(false);
              void run(
                { type: "research", payload: { researchId: id } },
                `Your city started studying ${def.name}.`,
              );
            }}
            onBlur={() => setConfirming(false)}
          >
            {confirming && closes ? (
              `Tap again. This closes ${RESEARCH_BRANCHES[closes].name} for your city.`
            ) : (
              <>
                Study for <span aria-hidden="true">{COIN}</span> {def.cost}
                <span className="sr-only">coins</span>
                <span className="text-xs font-normal text-muted-foreground">
                  ({def.ticks} days)
                </span>
              </>
            )}
          </Button>
        )
      ) : null}
    </li>
  );
}
