import { RESEARCH, type Projection } from "@cs/idle";
import { branchLabel } from "./research";

// The teacher's view of every city's research: the branch it chose, what it
// learned and what it's studying.
export function ResearchOverview({ game }: { game: Projection }) {
  return (
    <ul className="divide-y text-sm">
      {game.research.map((r) => (
        <li key={r.cityId} className="py-1.5">
          <div className="flex justify-between gap-2">
            <span className="font-semibold">
              {game.cities.find((c) => c.id === r.cityId)?.name}
            </span>
            <span className="text-right text-muted-foreground">
              {branchLabel(r)}
            </span>
          </div>
          {r.done.length ? (
            <p className="text-xs text-muted-foreground">
              {r.done.map((id) => RESEARCH[id].name).join(", ")}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
