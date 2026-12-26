import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  BUILDABLE,
  BUILDINGS,
  COST_GROWTH,
  GOOD_INFO,
  MAX_LEVEL,
  TILE_NAMES,
  buildCost,
  canAfford,
  copiesOf,
  getMap,
  hasBonusAt,
  landProblem,
  placementProblem,
  softCapEffect,
  softCapFactor,
  upgradeAllPlan,
  upgradeCost,
  buildingAdjacency,
  coverageEffect,
  effectText,
  isCovered,
  placementPreview,
  COVERAGE,
  workingCopyNumber,
  type BuildableKind,
  type Building,
  type GameMap,
  type ClientIntent,
  type Good,
  type PrivateCity,
  type Projection,
  type Tile,
} from "@cs/idle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildingEffects } from "../effects";
import { CostChips } from "../ui";
import { previewTone, ZoneEffects } from "./ZoneHints";

export type Run = (intent: ClientIntent, success?: string) => Promise<boolean>;

const TILE_INFO: Record<Tile["kind"], string> = {
  grass: "Open land.",
  woods:
    "Wood and animals live here. Lumber camps and hunting lodges must be built right next to woods.",
  water:
    "Fish live in the river. Fishing docks must touch it. Pollution from the cities on its banks makes it murky.",
  clay: "A clay deposit. A clay pit next to it digs more clay and pollutes less.",
  downtown: "Downtown: offices, shops and music halls. Nobody can build here.",
  copper:
    "A copper deposit. A copper mine next to it makes more copper and pollutes less.",
};

const STATUS_TEXT: Record<Building["status"], string> = {
  ok: "Working",
  stopped: "Stopped",
  "no-workers": "Not enough workers. Grow your city to run it.",
  "commons-empty": "There's nothing left to take nearby. Let it grow back.",
};

// The player's plot as a grid of buttons: another way to place a building
// that works with a keyboard or screen reader, next to tapping the 3D map.
// A grey spot can still be pressed: it says why nothing can go there, since a
// touch screen has no hover to show the reason. Tab goes only to spots that
// can take the building.
export function SpotPicker({
  map,
  city,
  kind,
  onPlace,
}: {
  map: GameMap;
  city: PrivateCity;
  kind: BuildableKind;
  onPlace: (tile: Tile) => void;
}) {
  const { plot } = map.cityInfo(city.id);
  // It opens at the top of the panel; a building picked further down the
  // list would leave it out of sight, so bring it into view.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, [kind]);
  return (
    <div
      ref={box}
      className="mb-3 scroll-mt-3 rounded-xl bg-primary/5 p-3 ring-1 ring-primary/30"
    >
      <p className="text-sm font-semibold">
        Where should the {BUILDINGS[kind].name} go?
      </p>
      <p className="text-xs text-muted-foreground">
        Tap a green spot here or on the map. ✨ marks a bonus; ＋ helps the
        buildings next door and − hurts them. Tap a grey spot to see why it's
        closed.
      </p>
      <div
        className="mx-auto mt-2 grid w-fit gap-1"
        style={{ gridTemplateColumns: `repeat(${plot.width}, 2.75rem)` }}
      >
        {map.plotTiles(map.cityInfo(city.id)).map((tile) => {
          const building = city.buildings.find(
            (b) => b.x === tile.x && b.y === tile.y,
          );
          const problem = placementProblem(map, city, kind, tile.x, tile.y);
          const preview = problem
            ? []
            : placementPreview(city, kind, tile.x, tile.y);
          const tone = previewTone(preview);
          const row = tile.y - plot.y + 1;
          const column = tile.x - plot.x + 1;
          return (
            <button
              key={`${tile.x}-${tile.y}`}
              type="button"
              aria-disabled={problem !== null}
              tabIndex={problem ? -1 : undefined}
              onClick={() => onPlace(tile)}
              title={problem?.message ?? preview.map(effectText).join("\n")}
              aria-label={
                problem
                  ? `Row ${row}, column ${column}: ${problem.message}`
                  : `Build here: row ${row}, column ${column}${hasBonusAt(map, kind, tile.x, tile.y) ? ", with a bonus" : ""}${preview.length ? `. ${preview.map(effectText).join(". ")}` : ""}`
              }
              className={cn(
                "relative grid size-11 place-items-center rounded-lg text-base",
                problem
                  ? "bg-secondary text-muted-foreground"
                  : "bg-primary/80 text-primary-foreground hover:bg-primary",
              )}
            >
              {building
                ? BUILDINGS[building.kind].icon
                : !problem && hasBonusAt(map, kind, tile.x, tile.y)
                  ? "✨"
                  : ""}
              {tone ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute -right-1 -top-1 grid size-4 place-items-center rounded-full text-[0.65rem] font-bold leading-none text-white",
                    tone === "good" ? "bg-green-600" : "bg-orange-500",
                  )}
                >
                  {tone === "good" ? "+" : "−"}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function BuildPanel({
  city,
  placing,
  building = false,
  highlight,
  onPick,
}: {
  city: PrivateCity;
  placing: BuildableKind | null;
  // A spot is chosen and the server hasn't answered yet.
  building?: boolean;
  // The tutorial points at a building to try.
  highlight?: BuildableKind;
  onPick: (kind: BuildableKind | null) => void;
}) {
  return (
    // Two columns when the panels sit under the map on an upright iPad.
    <ul className="-mx-1 grid portrait:grid-cols-2 portrait:gap-x-1">
      {BUILDABLE.map((kind) => {
        const def = BUILDINGS[kind];
        const cost = buildCost(city, kind);
        const affordable = canAfford(city, cost);
        const active = placing === kind;
        const owned = copiesOf(city, kind);
        // Diminishing returns for the copy this would be, if it works.
        // No building has the id "", so this counts every one switched on.
        const share =
          def.workers && def.output
            ? softCapFactor(workingCopyNumber(city, { id: "", kind }))
            : 1;
        return (
          <li key={kind}>
            <button
              type="button"
              aria-pressed={active}
              onClick={() => onPick(active ? null : kind)}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-primary/10 ring-1 ring-primary/40"
                  : "hover:bg-secondary",
                highlight === kind &&
                  !active &&
                  "animate-pulse ring-2 ring-primary",
              )}
            >
              <span
                className={cn(
                  "grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-2xl leading-none",
                  !affordable && !active && "grayscale-[60%]",
                )}
                aria-hidden="true"
              >
                {def.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span
                    className={cn(
                      "font-semibold",
                      !affordable && !active && "text-muted-foreground",
                    )}
                  >
                    {def.name}
                  </span>
                  {active ? (
                    <span className="text-xs font-semibold text-primary">
                      {building ? "Building…" : "Placing…"}
                    </span>
                  ) : !affordable ? (
                    <span className="text-xs text-muted-foreground">
                      Can't afford yet
                    </span>
                  ) : null}
                </span>
                <span className="mt-0.5 block text-sm leading-5 text-muted-foreground">
                  {def.blurb}
                </span>
                <span className="mt-1.5 block">
                  <CostChips cost={cost} have={city} />
                </span>
                {owned ? (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    You have {owned}. Each new one costs{" "}
                    {Math.round((COST_GROWTH - 1) * 100)}% more.
                    {share < 1
                      ? ` Less output: you have many ${def.plural}, so the next makes ${Math.round(share * 100)}%.`
                      : ""}
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function made(building: Building): string {
  const gains = (
    Object.entries(building.lastOutput) as [Good, number][]
  ).filter(([, n]) => n > 0);
  return gains.length
    ? gains
        .map(
          ([good, n]) => `${Math.round(n * 10) / 10} ${GOOD_INFO[good].icon}`,
        )
        .join(", ")
    : "nothing";
}

// The details' title takes focus when a row of "Your buildings" opens them.
export const DETAILS_TITLE_ID = "tile-details-title";

export function TileDetails({
  tile,
  game,
  city,
  run,
  onClose,
}: {
  tile: Tile;
  game: Projection;
  city: PrivateCity;
  run: Run;
  onClose: () => void;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const map = getMap(game.mapId);
  const owner = map.cityAt(tile.x, tile.y);
  const ownerCity = owner
    ? game.cities.find((c) => c.id === owner.id)
    : undefined;
  const building = ownerCity?.buildings.find(
    (b) => b.x === tile.x && b.y === tile.y,
  );
  const mine = owner?.id === city.id;
  const def = building ? BUILDINGS[building.kind] : undefined;
  const commons = tile.commons
    ? game.commons.find((c) => c.id === tile.commons)
    : undefined;

  let title: string = TILE_NAMES[tile.kind];
  if (def) title = def.name;
  else if (mine) title = "Your land";

  const bonusOn = building
    ? hasBonusAt(map, building.kind, building.x, building.y)
    : false;
  const effects = building ? buildingEffects(game, building) : [];
  const next =
    building && building.kind !== "hall" && building.level < MAX_LEVEL
      ? upgradeCost(building.kind, building.level + 1)
      : null;
  // "You have many farms" is only true of the student's own city.
  const softCap = building && mine ? softCapEffect(city, building) : null;
  // "Upgrade all": worth showing once two or more of this kind can go up.
  const kind = building && building.kind !== "hall" ? building.kind : null;
  const belowTop = kind
    ? city.buildings.filter((b) => b.kind === kind && b.level < MAX_LEVEL)
        .length
    : 0;
  const allPlan =
    kind && mine && belowTop >= 2 ? upgradeAllPlan(city, kind) : null;
  // Adjacency and coverage on this building (IDLE-PROTOTYPE §Where you
  // build).
  const zone =
    building && ownerCity
      ? [
          ...buildingAdjacency(ownerCity, building),
          ...[coverageEffect(ownerCity, building)].filter((e) => e !== null),
        ]
      : [];
  const coveredHome =
    building?.kind === "house" && ownerCity
      ? isCovered(ownerCity, building.x, building.y)
      : false;

  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2
            id={DETAILS_TITLE_ID}
            tabIndex={-1}
            className="flex items-center gap-2 text-lg font-semibold tracking-tight outline-none"
          >
            {def ? <span aria-hidden="true">{def.icon}</span> : null}
            {title}
            {building && building.kind !== "hall" ? (
              <span
                className="text-sm text-warn"
                aria-label={`Level ${building.level}`}
              >
                {"★".repeat(building.level)}
              </span>
            ) : null}
          </h2>
          {ownerCity ? (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <span
                className="size-2.5 rounded-full"
                style={{ background: ownerCity.color }}
              />
              {mine ? "Your city" : ownerCity.name}
            </p>
          ) : null}
        </div>
        <Button
          variant="ghost"
          className="size-8 p-0"
          onClick={onClose}
          aria-label="Close"
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>

      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        {def
          ? def.blurb
          : mine
            ? (landProblem(map, city, tile.x, tile.y)?.message ??
              "Open land in your city. Pick a building to build here.")
            : TILE_INFO[tile.kind]}
      </p>

      {commons ? (
        <p className="mt-2 text-sm font-semibold">
          {commons.name} health: {commons.health}%
          {commons.collapsed ? " · used up!" : ""}
        </p>
      ) : null}

      {building && def?.workers ? (
        <div className="mt-3 space-y-1 rounded-lg bg-secondary px-3 py-2 text-sm">
          <p
            className={cn(
              "font-semibold",
              building.status !== "ok" && "text-destructive",
            )}
          >
            {STATUS_TEXT[building.status]}
          </p>
          {building.status === "ok" ? (
            <p className="text-muted-foreground">
              Made {made(building)} last day.
            </p>
          ) : null}
          {softCap ? (
            <p className="text-warn">
              {softCap.source}: {softCap.percent}%. Different kinds of buildings
              don't get in each other's way.
            </p>
          ) : null}
        </div>
      ) : null}

      <ZoneEffects effects={zone} />
      {coveredHome ? (
        <p className="mt-2 text-sm text-muted-foreground">
          A park is within {COVERAGE.reach} steps, so these homes are looked
          after.
        </p>
      ) : null}
      {building && def && COVERAGE.by.includes(building.kind) ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Looks after homes within {COVERAGE.reach} steps (the blue ring on the
          map).
        </p>
      ) : null}
      {effects.length ? (
        <ul className="mt-2 rounded-md bg-secondary px-3 py-2 text-sm text-muted-foreground">
          {effects.map((effect) => (
            <li key={effect}>{effect}</li>
          ))}
        </ul>
      ) : null}

      {def?.bonus ? (
        <p
          className={cn(
            "mt-2 rounded-md px-3 py-2 text-sm",
            bonusOn
              ? "bg-primary/10 font-semibold text-primary"
              : "bg-secondary text-muted-foreground",
          )}
        >
          {bonusOn ? "Bonus on: " : "Bonus: "}
          {def.bonus.text}
        </p>
      ) : null}

      {building && mine && building.kind !== "hall" ? (
        <div className="mt-4 space-y-2">
          {next ? (
            <Button
              className="h-auto w-full flex-col gap-1 py-2"
              onClick={() =>
                run(
                  { type: "upgrade", payload: { buildingId: building.id } },
                  `${def?.name} upgraded!`,
                )
              }
              disabled={game.phase !== "running"}
            >
              <span>Upgrade to level {building.level + 1}</span>
              <CostChips cost={next} have={city} />
            </Button>
          ) : (
            <p className="text-center text-sm font-semibold text-muted-foreground">
              Top level reached ★★★
            </p>
          )}
          {allPlan && kind ? (
            <Button
              variant="outline"
              className="h-auto w-full flex-col gap-1 py-2"
              disabled={game.phase !== "running" || !allPlan.buildings.length}
              onClick={() =>
                run(
                  {
                    type: "upgradeAll",
                    payload: {
                      kind,
                      expected: allPlan.buildings.map((b) => ({
                        buildingId: b.id,
                        level: b.level,
                      })),
                    },
                  },
                  // No count: a teammate may have changed it on the way.
                  `Your ${BUILDINGS[kind].plural} were upgraded!`,
                )
              }
            >
              <span>
                {allPlan.buildings.length
                  ? `Upgrade all ${BUILDINGS[kind].plural} (${allPlan.buildings.length} of ${belowTop})`
                  : `Upgrade all ${BUILDINGS[kind].plural}: can't afford any yet`}
              </span>
              {allPlan.buildings.length ? (
                <CostChips cost={allPlan.cost} have={city} />
              ) : null}
            </Button>
          ) : null}
          <div className="flex gap-2">
            {def?.workers ? (
              <Button
                variant="outline"
                className="flex-1"
                disabled={game.phase !== "running"}
                onClick={() =>
                  run({ type: "toggle", payload: { buildingId: building.id } })
                }
              >
                {building.running ? "Stop" : "Start"}
              </Button>
            ) : null}
            <Button
              variant="outline"
              className={cn(
                "flex-1",
                confirmRemove && "border-destructive text-destructive",
              )}
              disabled={game.phase !== "running"}
              onClick={async () => {
                if (!confirmRemove) {
                  setConfirmRemove(true);
                  return;
                }
                if (
                  await run({
                    type: "demolish",
                    payload: { buildingId: building.id },
                  })
                )
                  onClose();
              }}
              onBlur={() => setConfirmRemove(false)}
            >
              {confirmRemove ? "Tap again to remove" : "Remove"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
