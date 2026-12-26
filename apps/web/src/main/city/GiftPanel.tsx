import { useState } from "react";
import type { Gift, TeamProjection } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { cityName, icon, num, resourceName } from "../look";
import { Panel, Select } from "../ui";
import type { Act } from "../useNotices";
import type { Live } from "../useRoom";
import { clampBid } from "./bids";
import { Blocked, Stepper } from "./controls";
import {
  giftTarget,
  giftsByRound,
  giftsBySender,
  newGifts,
  noGiftTarget,
} from "./gifts";
import { blocked, type Situation } from "./rules";

const what = (scenario: Scenario, g: Pick<Gift, "resource" | "amount">) =>
  `${num(g.amount)} ${resourceName(scenario, g.resource).toLowerCase()}`;

// REQ-025, REQ-026.
export function GiftPanel({
  live,
  now,
  act,
  notify,
}: {
  live: Live<TeamProjection>;
  now: Situation;
  act: Act;
  notify: (text: string, tone: "good") => void;
}) {
  const { scenario, state } = live;
  const others = scenario.cities.filter((c) => c.id !== state.cityId);
  const [picked, setPicked] = useState(others[0]?.id ?? "");
  const to = giftTarget(others, picked);
  const [resource, setResource] = useState(scenario.resources[0]!.id);
  const [wanted, setWanted] = useState(1);
  const [sending, setSending] = useState(false);
  const held = state.city?.resources[resource] ?? 0;
  const limits = { min: 1, max: held };
  // The stock can drop under the amount while the form is open.
  const amount = clampBid(wanted, limits);
  const reason = blocked("giftResource", now) ?? noGiftTarget(others);

  return (
    <div className="grid items-start gap-3 md:grid-cols-2">
      <Panel title="Give to another city">
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setSending(true);
            const reply = await act({
              type: "giftResource",
              payload: { to, resource, amount },
            });
            setSending(false);
            if (reply.ok) {
              setWanted(1);
              notify(
                `You gave ${what(scenario, { resource, amount })} to ${cityName(scenario, to)}.`,
                "good",
              );
            }
          }}
        >
          <Blocked reason={reason} />
          <label className="flex flex-col gap-1 text-sm font-medium">
            City
            <Select
              className="h-11"
              value={to}
              onChange={(e) => setPicked(e.target.value)}
            >
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            What
            <Select
              className="h-11"
              value={resource}
              onChange={(e) => setResource(e.target.value)}
            >
              {scenario.resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {icon(r.id)} {r.name} (you have{" "}
                  {num(state.city?.resources[r.id] ?? 0)})
                </option>
              ))}
            </Select>
          </label>
          <div className="flex flex-col gap-1 text-sm font-medium">
            <span aria-hidden="true">How many</span>
            <Stepper
              label="How many"
              value={amount}
              canAdd={amount < held}
              disabled={reason !== null}
              onStep={(step) => setWanted(clampBid(amount + step, limits))}
              onType={setWanted}
            />
          </div>
          <Button
            type="submit"
            className="h-11"
            disabled={reason !== null || amount === 0 || sending}
          >
            {amount === 0
              ? "Give"
              : `Give ${what(scenario, { resource, amount })}`}
          </Button>
          <p className="text-sm text-muted-foreground">
            It goes right away. You can&apos;t take it back.
          </p>
        </form>
      </Panel>
      <Panel title="Gifts so far">
        {state.gifts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No gifts yet.</p>
        ) : (
          giftsByRound(state.gifts).map(({ round, gifts }) => (
            <section key={round} className="mt-3 first:mt-0">
              <h3 className="text-sm font-semibold text-muted-foreground">
                Round {round}
              </h3>
              <ul className="text-sm leading-7">
                {gifts.map((g, i) => (
                  <li key={gifts.length - i}>
                    <span aria-hidden="true">{icon(g.resource)}</span>{" "}
                    {g.from === state.cityId
                      ? `You gave ${what(scenario, g)} to ${cityName(scenario, g.to)}`
                      : `${cityName(scenario, g.from)} gave you ${what(scenario, g)}`}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </Panel>
    </div>
  );
}

// RULE-103: gifts that arrived since the page opened or the last dismissal.
// Key it by city, so a player moved to another team starts fresh.
export function GiftNotice({
  scenario,
  gifts,
  city,
}: {
  scenario: Scenario;
  gifts: Gift[];
  city: string;
}) {
  const [seen, setSeen] = useState(gifts.length);
  return (
    <div aria-live="polite" className="empty:sr-only">
      <GiftBanner
        key={seen}
        scenario={scenario}
        arrived={newGifts(gifts, seen, city)}
        onDismiss={() => setSeen(gifts.length)}
      />
    </div>
  );
}

// REQ-025: the banner drops in when the first new gift arrives, headed by the
// city that gave it. Later gifts join it without moving it again, and it stays
// still when the city view changes the order of its columns.
export function GiftBanner({
  scenario,
  arrived,
  onDismiss,
}: {
  scenario: Scenario;
  arrived: Gift[];
  onDismiss: () => void;
}) {
  const [landed, setLanded] = useState(false);
  if (arrived.length === 0) return null;
  return (
    <div
      onAnimationEnd={() => setLanded(true)}
      className={cn(
        !landed && "animate-gift-in",
        "flex items-start justify-between gap-3 rounded-2xl border border-positive/40 bg-card py-1.5 pr-1.5 pl-4 text-sm",
      )}
    >
      <div className="flex flex-col gap-1 py-1.5">
        {giftsBySender(arrived).map(({ from, gifts }) => (
          <div key={from}>
            <h2 className="font-semibold">
              <span aria-hidden="true">🎁</span> Gift from{" "}
              {cityName(scenario, from)}
            </h2>
            <ul className="leading-6">
              {gifts.map((g, i) => (
                <li key={i}>
                  You got {what(scenario, g)}
                  {/* A later gift is read out on its own, without the heading. */}
                  <span className="sr-only">
                    {" "}
                    from {cityName(scenario, from)}
                  </span>
                  .
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <Button variant="ghost" className="h-11" onClick={onDismiss}>
        OK
      </Button>
    </div>
  );
}
