import {
  fieldCount,
  nextField,
  type GameMap,
  type PrivateCity,
} from "@cs/idle";
import { Button } from "@/components/ui/button";
import { COIN } from "../format";
import type { Run } from "./BuildPanel";

// At the top of the Build tab while some of the city's land is locked: what
// opens the next field, and a button to open it now for coins.
export function LandPanel({
  map,
  city,
  run,
}: {
  map: GameMap;
  city: PrivateCity;
  run: Run;
}) {
  const next = nextField(map, city);
  const fields = fieldCount(map, city.id);
  if (!next) return null;
  return (
    <section className="mb-3 rounded-xl border border-dashed p-3">
      <h3 className="text-sm font-semibold">
        <span aria-hidden="true" className="mr-1">
          🔒
        </span>
        More land{fields > 1 ? `: field ${next.field} of ${fields}` : ""}
      </h3>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Opens for free when your city has {next.people} people (you have{" "}
        {city.population}). The grey tiles on the map are waiting.
      </p>
      <Button
        variant="outline"
        className="mt-2"
        disabled={city.coins < next.cost}
        // The `land.unlocked` toast tells the whole team, buyer included.
        onClick={() => run({ type: "buyLand", payload: { field: next.field } })}
      >
        Open it now for <span aria-hidden="true">{COIN}</span> {next.cost}
        <span className="sr-only">coins</span>
      </Button>
    </section>
  );
}
