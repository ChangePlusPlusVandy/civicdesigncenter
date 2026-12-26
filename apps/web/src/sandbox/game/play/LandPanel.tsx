import { LAND_FIELDS, nextField, type PrivateCity } from "@cs/idle";
import { Button } from "@/components/ui/button";
import { COIN } from "../format";
import type { Run } from "./BuildPanel";

// At the top of the Build tab while some of the city's land is locked: what
// opens the next field, and a button to open it now for coins.
export function LandPanel({
  city,
  live,
  run,
}: {
  city: PrivateCity;
  // The game refuses a purchase unless it is running.
  live: boolean;
  run: Run;
}) {
  const next = nextField(city);
  if (!next) return null;
  return (
    <section className="mb-3 rounded-xl border border-dashed p-3">
      <h3 className="text-sm font-semibold">
        <span aria-hidden="true" className="mr-1">
          🔒
        </span>
        More land: field {next.field} of {LAND_FIELDS.length}
      </h3>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Opens for free when your city has {next.people} people (you have{" "}
        {city.population}). The grey tiles on the map are waiting.
      </p>
      <Button
        variant="outline"
        className="mt-2"
        disabled={!live || city.coins < next.cost}
        onClick={() =>
          run(
            { type: "buyLand", payload: {} },
            `Field ${next.field} is open. More room to build!`,
          )
        }
      >
        Open it now for <span aria-hidden="true">{COIN}</span> {next.cost}
        <span className="sr-only">coins</span>
      </Button>
    </section>
  );
}
