import type { Lot, TeamProjection } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildingName, icon, num, resourceName } from "../look";
import type { Live } from "../useRoom";
import { overCommitted, stepBid, clampBid } from "./bids";
import { BuildingFacts } from "./BuildingFacts";
import { Blocked, Stepper, Warning } from "./controls";
import { LotResults } from "./LotResults";
import { blocked, type Situation } from "./rules";
import { targetTiles } from "./tiles";
import type { Bids } from "./useBids";

// REQ-022, RULE-050 – RULE-055.
export function AuctionPanel({
  live,
  now,
  bids,
}: {
  live: Live<TeamProjection>;
  now: Situation;
  bids: Bids;
}) {
  const { scenario, state } = live;
  const open = state.phase === "auction";
  const held = state.city?.resources ?? {};
  const over = open ? overCommitted(state.lots, bids.bidOn, held) : [];
  const { tieCost } = scenario.auction;
  return (
    <div className="flex flex-col gap-3">
      {open ? (
        <>
          {/* Names the lot cards below for heading navigation. */}
          <h2 className="sr-only">Up for auction</h2>
          {/* The warning takes the hint's place, so the bid buttons don't
              jump, and stays in view while the cards scroll. */}
          <div
            aria-live="polite"
            className={cn("grid gap-2", over.length > 0 && "sticky top-0 z-10")}
          >
            {over.map((r) => {
              const name = resourceName(scenario, r.resource).toLowerCase();
              return (
                <Warning key={r.resource}>
                  Your {name} bids add up to {num(r.total)}, but you have{" "}
                  {num(r.held)}. Bids are settled in order, so the later ones
                  may fail.
                </Warning>
              );
            })}
            {over.length === 0 ? (
              <p className="flex min-h-10.5 items-center text-sm leading-6 text-muted-foreground">
                Bid with the resource on each card. If two cities tie for the
                highest bid, nobody wins
                {tieCost > 0 ? ` and each of them pays ${tieCost}` : ""}.
              </p>
            ) : null}
          </div>
          <Blocked reason={blocked("placeBid", now)} />
        </>
      ) : (
        <LotResults live={live} />
      )}
      {!open && state.lots.length > 0 ? (
        <h2 className="text-base font-semibold tracking-tight">
          Not sold yet
          {state.phase === "ended" ? null : (
            <span className="font-normal text-muted-foreground">
              {" "}
              · back in the next auction
            </span>
          )}
        </h2>
      ) : null}
      {open && state.lots.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          There is nothing to bid on this round.
        </p>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {state.lots.map((lot) => (
          <li key={lot.id}>
            <LotCard
              scenario={scenario}
              lot={lot}
              held={held[lot.resource] ?? 0}
              bid={open ? bids.bidOn(lot.id) : null}
              disabled={blocked("placeBid", now) !== null}
              noPlace={
                !!state.cityId &&
                targetTiles(
                  scenario,
                  state.buildings,
                  state.cityId,
                  lot.buildingType,
                ).length === 0
              }
              onBid={(amount) => bids.setBid(lot.id, amount)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function LotCard({
  scenario,
  lot,
  held,
  bid,
  disabled,
  noPlace,
  onBid,
}: {
  scenario: Scenario;
  lot: Lot;
  held: number;
  // Null outside the auction: the card only shows the building.
  bid: number | null;
  disabled: boolean;
  // The city has no free tile that this building may stand on.
  noPlace: boolean;
  onBid: (amount: number) => void;
}) {
  const name = buildingName(scenario, lot.buildingType);
  const resource = resourceName(scenario, lot.resource).toLowerCase();
  const limits = { min: scenario.auction.minBid, max: held };
  return (
    <article
      aria-label={name}
      className="flex h-full flex-col gap-1 rounded-2xl border bg-card p-3"
    >
      <h3 className="text-base font-semibold tracking-tight">
        <span aria-hidden="true">{icon(lot.buildingType)}</span> {name}
      </h3>
      <BuildingFacts scenario={scenario} type={lot.buildingType} />
      <div className="mt-auto pt-2">
        <p className="text-sm font-semibold">
          <span aria-hidden="true">{icon(lot.resource)}</span> Bid with{" "}
          {resource}
          {bid === null ? null : (
            <span className="font-normal text-muted-foreground tabular-nums">
              {" "}
              · you have {num(held)}
            </span>
          )}
        </p>
        {bid === null ? null : (
          <div className="mt-1.5 flex items-center gap-1">
            <Stepper
              label={`Bid on the ${name} in ${resource}`}
              value={bid}
              canAdd={bid < held && held >= limits.min}
              disabled={disabled}
              onStep={(step) => onBid(stepBid(bid, step, limits))}
              onType={(amount) => onBid(clampBid(amount, limits))}
            />
            {bid > 0 ? (
              <Button
                variant="ghost"
                className="h-11 px-2"
                disabled={disabled}
                aria-label={`Clear the bid on the ${name}`}
                onClick={() => onBid(0)}
              >
                Clear
              </Button>
            ) : null}
          </div>
        )}
        {bid !== null && noPlace ? (
          <p className="mt-1 text-sm text-accent-foreground">
            Your city has no free place for this building.
          </p>
        ) : null}
        {bid !== null && bid > held ? (
          <p className="mt-1 text-sm text-accent-foreground">
            You only have {held} now. This bid will fail.
          </p>
        ) : null}
        {bid !== null && held < limits.min ? (
          <p className="mt-1 text-sm text-muted-foreground">
            You need at least {limits.min} {resource} to bid.
          </p>
        ) : null}
      </div>
    </article>
  );
}
