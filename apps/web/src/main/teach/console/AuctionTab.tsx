import { useState } from "react";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import type { LotResult } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { Button } from "@/components/ui/button";
import {
  buildingName,
  cityName,
  cityOf,
  icon,
  num,
  resourceName,
} from "../../look";
import { CityDot, Confirm, Panel, Select } from "../../ui";
import { bidOutcome, isRunning } from "./round";
import type { TabProps } from "./types";

export function AuctionTab({
  live,
  act,
  hideBids,
  onHideBids,
}: TabProps & { hideBids: boolean; onHideBids: (hide: boolean) => void }) {
  const { scenario, state } = live;
  const [removing, setRemoving] = useState<string | null>(null);
  const outcome = new Map(
    hideBids ? [] : bidOutcome(scenario, state).map((r) => [r.id, r]),
  );
  const editable = isRunning(state.phase);
  const doomed = state.lots.find((l) => l.id === removing);
  return (
    <div className="space-y-4">
      <Panel
        title={`Up for auction (${state.lots.length})`}
        aside={
          <Button
            variant="outline"
            aria-pressed={hideBids}
            onClick={() => onHideBids(!hideBids)}
          >
            {hideBids ? (
              <Eye className="size-4" aria-hidden="true" />
            ) : (
              <EyeOff className="size-4" aria-hidden="true" />
            )}
            {hideBids ? "Show bids" : "Hide bids"}
          </Button>
        }
      >
        <p className="-mt-1 mb-2 text-sm text-muted-foreground">
          {hideBids
            ? "Bids are hidden in case your screen is mirrored."
            : "Bids are secret. Make sure students can't see this screen."}
        </p>
        {state.lots.length === 0 ? (
          <p className="py-3 text-sm text-muted-foreground">
            Nothing is up for auction.
          </p>
        ) : (
          <ul className="divide-y border-y">
            {state.lots.map((lot) => {
              const bids = Object.entries(state.bids[lot.id] ?? {}).sort(
                ([, a], [, b]) => b - a,
              );
              const result = outcome.get(lot.id);
              return (
                <li
                  key={lot.id}
                  className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm"
                >
                  <span className="w-52">
                    <span className="font-semibold">
                      <span aria-hidden="true">{icon(lot.buildingType)}</span>{" "}
                      {buildingName(scenario, lot.buildingType)}
                    </span>
                    <span className="block text-muted-foreground">
                      paid in{" "}
                      <span aria-hidden="true">{icon(lot.resource)}</span>{" "}
                      {resourceName(scenario, lot.resource).toLowerCase()}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    {bids.length === 0 ? (
                      <span className="text-muted-foreground">
                        {state.phase === "auction" ? "No bids yet" : "No bids"}
                      </span>
                    ) : hideBids ? (
                      `${bids.length} ${bids.length === 1 ? "bid" : "bids"} in`
                    ) : (
                      <>
                        <ul className="flex flex-wrap gap-x-4 gap-y-1">
                          {bids.map(([city, amount]) => (
                            <Bid
                              key={city}
                              scenario={scenario}
                              city={city}
                              amount={amount}
                              result={result}
                            />
                          ))}
                        </ul>
                        {result?.result === "tie" ? (
                          <span className="mt-1 block font-semibold text-accent-foreground">
                            Tie: nobody wins, each pays {num(result.cost)}
                          </span>
                        ) : null}
                      </>
                    )}
                  </span>
                  <Button
                    variant="ghost"
                    className="px-3 text-muted-foreground pointer-coarse:w-11"
                    disabled={!editable}
                    aria-label={`Take ${buildingName(scenario, lot.buildingType)} out of the auction`}
                    onClick={() => setRemoving(lot.id)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {editable ? <AddLot scenario={scenario} act={act} /> : null}
      </Panel>

      {state.lotResults.length > 0 ? (
        <Panel title="Last auction">
          <ul className="divide-y text-sm">
            {state.lotResults.map((r) => (
              <li
                key={r.id}
                className="flex min-h-10 flex-wrap items-center gap-x-4 py-1.5"
              >
                <span className="w-52 font-semibold">
                  <span aria-hidden="true">{icon(r.buildingType)}</span>{" "}
                  {buildingName(scenario, r.buildingType)}
                </span>
                <Result scenario={scenario} result={r} />
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {doomed ? (
        <Confirm
          title="Take it out of the auction?"
          body={`The ${buildingName(scenario, doomed.buildingType)} and any bids on it are removed. Nobody pays.`}
          action="Take out"
          onConfirm={() =>
            void act({ type: "removeLot", payload: { lot: doomed.id } })
          }
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </div>
  );
}

function Bid({
  scenario,
  city,
  amount,
  result,
}: {
  scenario: Scenario;
  city: string;
  amount: number;
  result: LotResult | undefined;
}) {
  const wins = result?.result === "won" && result.city === city;
  const ties = result?.result === "tie" && result.tiedCities.includes(city);
  return (
    <li className="flex items-center gap-1.5 whitespace-nowrap">
      <CityDot color={cityOf(scenario, city)?.color} />
      <span className={wins || ties ? "font-semibold" : undefined}>
        {cityName(scenario, city)}{" "}
        <span className="tabular-nums">{num(amount)}</span>
      </span>
      {wins ? (
        <span className="font-semibold text-positive">wins</span>
      ) : ties ? (
        <span className="font-semibold text-accent-foreground">ties</span>
      ) : null}
    </li>
  );
}

function Result({
  scenario,
  result: r,
}: {
  scenario: Scenario;
  result: LotResult;
}) {
  const resource = resourceName(scenario, r.resource).toLowerCase();
  switch (r.result) {
    case "won":
      return (
        <span className="flex items-center gap-1.5">
          <CityDot color={cityOf(scenario, r.city)?.color} />
          {cityName(scenario, r.city)} won it for {num(r.amount)} {resource}
        </span>
      );
    case "tie":
      return (
        <span>
          Tie between{" "}
          {r.tiedCities.map((id) => cityName(scenario, id)).join(" and ")}. Each
          paid {num(r.cost)} {resource}.
        </span>
      );
    case "no_bids":
      return <span className="text-muted-foreground">No bids</span>;
  }
}

function AddLot({
  scenario,
  act,
}: {
  scenario: Scenario;
  act: TabProps["act"];
}) {
  const [buildingType, setBuildingType] = useState("");
  const [resource, setResource] = useState("");
  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void act({
          type: "addLot",
          payload: {
            ...(buildingType && { buildingType }),
            ...(resource && { resource }),
          },
        });
      }}
    >
      <label>
        <span className="mb-1 block text-muted-foreground">Building</span>
        <Select
          value={buildingType}
          onChange={(e) => setBuildingType(e.target.value)}
        >
          <option value="">Random building</option>
          {scenario.buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </label>
      <label>
        <span className="mb-1 block text-muted-foreground">Paid in</span>
        <Select value={resource} onChange={(e) => setResource(e.target.value)}>
          <option value="">Random resource</option>
          {scenario.resources.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
      </label>
      <Button type="submit" variant="outline">
        Add to auction
      </Button>
    </form>
  );
}
