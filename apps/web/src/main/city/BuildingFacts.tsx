import type { ReactNode } from "react";
import type { Scenario } from "@cs/shared";
import { cn } from "@/lib/utils";
import { buildingOf, icon, kindLook, num, resourceName, signed } from "../look";

// "🪵 2 lumber": the icon helps to scan, the word says what it is.
export function Things({
  scenario,
  amounts,
  plus = false,
  empty = "nothing",
  zeros = false,
}: {
  scenario: Scenario;
  amounts: Record<string, number>;
  plus?: boolean;
  empty?: string;
  // Also lists what is at 0.
  zeros?: boolean;
}) {
  const entries = Object.entries(amounts).filter(([, n]) => zeros || n !== 0);
  if (entries.length === 0) return <>{empty}</>;
  return (
    <span className="inline-flex flex-wrap gap-x-3 tabular-nums">
      {entries.map(([id, n]) => (
        <span key={id} className="whitespace-nowrap">
          <span aria-hidden="true">{icon(id)}</span> {plus ? signed(n) : num(n)}{" "}
          {resourceName(scenario, id).toLowerCase()}
        </span>
      ))}
    </span>
  );
}

// What a building uses, makes and wants to touch.
export function BuildingFacts({
  scenario,
  type,
  className,
  children,
}: {
  scenario: Scenario;
  type: string;
  className?: string;
  // More rows, as <Fact>s.
  children?: ReactNode;
}) {
  const def = buildingOf(scenario, type);
  if (!def) return null;
  const near = def.adjacency;
  const kind = near && kindLook(near.featureKind).name;
  const has = (amounts: Record<string, number>) =>
    Object.values(amounts).some((n) => n !== 0);
  return (
    <dl
      className={cn(
        "grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm leading-5",
        className,
      )}
    >
      <Fact name="Uses">
        <Things scenario={scenario} amounts={def.upkeep} />
      </Fact>
      <Fact name="Makes">
        <Things scenario={scenario} amounts={def.output} />
      </Fact>
      {near?.required ? <Fact name="Needs">must touch {kind}</Fact> : null}
      {near && has(near.bonusOutput) ? (
        <Fact name="Bonus">
          <Things scenario={scenario} amounts={near.bonusOutput} plus /> next to{" "}
          {kind}
        </Fact>
      ) : null}
      {near && has(near.draws) ? (
        <Fact name="Takes">
          <Things scenario={scenario} amounts={near.draws} /> from{" "}
          {kind && kind in near.draws ? "nature" : kind}
        </Fact>
      ) : null}
      {near && has(near.affects) ? (
        <Fact name="Adds">
          <Things scenario={scenario} amounts={near.affects} plus /> to {kind}
        </Fact>
      ) : null}
      {children}
    </dl>
  );
}

export function Fact({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <>
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}
