import {
  CITY_POLICIES,
  CITY_POLICY_IDS,
  CITY_POLICY_NUMBERS,
  POLICIES,
  coveredBy,
  type CityPolicyId,
  type PrivateCity,
  type Projection,
  type PublicCity,
} from "@cs/idle";
import { Section } from "@/sandbox/game/ui";
import { cn } from "@/lib/utils";
import type { Run } from "./BuildPanel";

// What the renewable subsidy would cost today: per running clay pit and
// copper mine (policies.ts).
function subsidyBill(city: PrivateCity): number {
  const machines = city.buildings.filter(
    (b) => b.running && (b.kind === "clay-pit" || b.kind === "copper-mine"),
  ).length;
  return Math.round(machines * CITY_POLICY_NUMBERS.subsidyCost * 100) / 100;
}

// The City tab's policy levers: each a toggle with its effects spelled out,
// and a note when a Town Meeting rule covers part of it. Every city's
// choices are public: the projector shows them too.
export function PolicyPanel({
  game,
  city,
  run,
}: {
  game: Projection;
  city: PrivateCity;
  run: Run;
}) {
  const live = game.phase === "running";
  return (
    <Section title="Your city's policies">
      <p className="mb-2 text-xs text-muted-foreground">
        Every city can see what you choose. Town Meeting rules come first: if a
        class rule already does the same thing, your policy doesn't add to it.
      </p>
      <ul className="space-y-2">
        {CITY_POLICY_IDS.map((id) => {
          const def = CITY_POLICIES[id];
          const on = city.policies.includes(id);
          const rule = coveredBy(game, id);
          return (
            <li
              key={id}
              className={cn(
                "rounded-xl border p-2.5",
                on && "border-primary bg-primary/5",
              )}
            >
              <div className="flex items-start gap-2">
                <span aria-hidden="true" className="text-lg leading-6">
                  {def.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold leading-6">{def.name}</p>
                  <p className="text-xs text-muted-foreground">{def.summary}</p>
                </div>
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={!live}
                  onClick={() =>
                    void run(
                      {
                        type: "setCityPolicy",
                        payload: { policyId: id, on: !on },
                      },
                      `${def.name} ${on ? "off" : "on"}.`,
                    )
                  }
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1 text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                    on
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-foreground hover:bg-secondary/80",
                  )}
                >
                  {on ? "On" : "Off"}
                  <span className="sr-only"> {def.name}</span>
                </button>
              </div>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-8 text-xs">
                {def.effects.map((line) => (
                  <li key={line}>{line}</li>
                ))}
                {id === "renewable-subsidy" && !rule ? (
                  <li className="font-semibold">
                    Today: {subsidyBill(city)} coins a day.
                  </li>
                ) : null}
              </ul>
              {rule && def.overlaps ? (
                <p className="mt-1.5 rounded-lg bg-secondary px-2 py-1 text-xs">
                  🏛️ Covered by {POLICIES[rule].name}: {def.overlaps.part}.
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

// Small icons for a city's policies, for lists any audience sees.
export function PolicyBadges({
  city,
  className,
  large = false,
}: {
  city: Pick<PublicCity, "policies">;
  className?: string;
  // Bigger text, for the projector.
  large?: boolean;
}) {
  if (!city.policies.length) return null;
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {city.policies.map((id: CityPolicyId) => (
        <span
          key={id}
          className={cn(
            "rounded-full bg-secondary px-2 py-0.5 font-medium",
            large ? "text-base" : "text-sm",
          )}
        >
          <span aria-hidden="true">{CITY_POLICIES[id].icon}</span>{" "}
          {CITY_POLICIES[id].name}
        </span>
      ))}
    </span>
  );
}
