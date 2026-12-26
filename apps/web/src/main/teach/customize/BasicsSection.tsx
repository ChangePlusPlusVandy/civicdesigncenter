import { Minus, Plus } from "lucide-react";
import { STAT_IDS } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { MapView } from "../../MapView";
import { MIN_CITIES, toScenario } from "./draft";
import { fieldId, useEditor } from "./editor";
import { AmountFields, NameField, NumField } from "./fields";

export function BasicsSection() {
  const { draft, scenario, set, update } = useEditor();
  const { cityCount } = draft;
  const most = scenario.cities.length;
  const setCount = (n: number) => update({ ...draft, cityCount: n });
  return (
    <div className="grid gap-x-8 gap-y-6 md:grid-cols-[minmax(0,1fr)_15rem] lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-6">
        <fieldset>
          <legend className="text-sm font-semibold">Cities</legend>
          <div className="mt-2 flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="w-10 px-0 pointer-coarse:w-11"
              aria-label="One city fewer"
              disabled={cityCount <= MIN_CITIES}
              onClick={() => setCount(cityCount - 1)}
            >
              <Minus className="size-4" aria-hidden="true" />
            </Button>
            <output
              aria-live="polite"
              className="min-w-20 text-center font-semibold tabular-nums"
            >
              {cityCount} {cityCount === 1 ? "city" : "cities"}
            </output>
            <Button
              type="button"
              variant="outline"
              className="w-10 px-0 pointer-coarse:w-11"
              aria-label="One city more"
              disabled={cityCount >= most}
              onClick={() => setCount(cityCount + 1)}
            >
              <Plus className="size-4" aria-hidden="true" />
            </Button>
            <span className="text-sm text-muted-foreground">
              {most} at most on this map
            </span>
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {scenario.cities.slice(0, cityCount).map((c, i) => (
              <li key={c.id} className="flex items-start gap-2">
                <input
                  id={fieldId(`cities.${c.id}.color`)}
                  type="color"
                  value={c.color}
                  onChange={(e) => set(`cities.${c.id}.color`, e.target.value)}
                  aria-label={`${c.name || `City ${i + 1}`}: colour`}
                  className="h-10 w-11 shrink-0 pointer-coarse:h-11 cursor-pointer rounded-xl border border-input bg-card p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <NameField
                  k={`cities.${c.id}.name`}
                  label={`Name of city ${i + 1}`}
                  hideLabel
                  className="flex-1"
                />
              </li>
            ))}
          </ul>
        </fieldset>

        <AmountFields
          legend="Resources every city starts with"
          path="start.resources"
          ids={scenario.resources.map((r) => r.id)}
        />
        <AmountFields
          legend="People, happiness and pollution at the start"
          path="start.stats"
          ids={[...STAT_IDS]}
        />
      </div>

      <div className="space-y-6">
        <figure className="mx-auto w-full max-w-72 md:max-w-none">
          <MapView
            scenario={toScenario(draft)}
            buildings={[]}
            showCityNames
            className="w-full rounded-xl"
          />
          <figcaption className="mt-1.5 text-sm text-muted-foreground">
            The map. Its size stays the same with fewer cities.
          </figcaption>
        </figure>
        <fieldset>
          <legend className="text-sm font-semibold">Auction</legend>
          <div className="mt-1.5 space-y-2">
            <NumField k="auction.lots.min">
              Fewest buildings for sale each round
            </NumField>
            <NumField k="auction.lots.max">Most buildings for sale</NumField>
            <NumField k="auction.minBid">Lowest bid allowed</NumField>
            <NumField k="auction.tieCost">
              When cities tie, each one pays
            </NumField>
          </div>
        </fieldset>
      </div>
    </div>
  );
}
