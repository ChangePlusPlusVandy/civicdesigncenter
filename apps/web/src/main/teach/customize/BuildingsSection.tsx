import { ChevronRight } from "lucide-react";
import { STAT_IDS, type BuildingDef } from "@cs/shared";
import { Amounts } from "../../ui";
import { icon } from "../../look";
import { heldBy, kindName, toggleBuilding } from "./draft";
import { fieldId, useEditor } from "./editor";
import { AmountFields, Check, NameField, NumField } from "./fields";

export function BuildingsSection() {
  const { draft, scenario, update, problems } = useEditor();
  const problem = problems.get("buildings");
  return (
    <div>
      <p className="max-w-prose text-sm leading-6 text-muted-foreground">
        Only the ticked buildings come up for auction. Open one to change what
        it needs and makes each round.
      </p>
      {problem ? (
        <p className="mt-2 text-sm font-medium text-destructive">{problem}</p>
      ) : null}
      <ul className="mt-3 divide-y border-y">
        {scenario.buildings.map((b, i) => (
          <li key={b.id} className="flex items-start gap-3">
            <Check
              id={i === 0 ? fieldId("buildings") : undefined}
              checked={!draft.off.includes(b.id)}
              onChange={() => update(toggleBuilding(draft, b.id))}
              className="mt-1 px-1"
            >
              <span className="sr-only">Use {b.name}</span>
            </Check>
            <BuildingEditor
              building={b}
              used={!draft.off.includes(b.id)}
              hasProblem={[...problems.keys()].some((k) =>
                k.startsWith(`buildings.${b.id}.`),
              )}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function BuildingEditor({
  building: b,
  used,
  hasProblem,
}: {
  building: BuildingDef;
  used: boolean;
  hasProblem: boolean;
}) {
  const { scenario, set } = useEditor();
  const at = `buildings.${b.id}`;
  const resources = scenario.resources.map((r) => r.id);
  const cityKeys = [...resources, ...STAT_IDS];
  const near = b.adjacency;
  const nature = near ? kindName(near.featureKind) : "";
  const held = near ? heldBy(scenario, near.featureKind) : [];
  const affected = held.includes("pollution") ? held : [...held, "pollution"];
  return (
    <details className="group min-w-0 flex-1">
      <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 rounded-lg py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex w-44 items-center gap-2 font-semibold">
          <span aria-hidden="true">{icon(b.id)}</span>
          <span className="truncate">{b.name || "No name"}</span>
        </span>
        <span className="min-w-0 flex-1">
          {used ? (
            <>
              <Amounts scenario={scenario} amounts={b.upkeep} />{" "}
              <span aria-hidden="true">→</span>
              <span className="sr-only">makes</span>{" "}
              <Amounts scenario={scenario} amounts={b.output} />
            </>
          ) : (
            <span className="text-muted-foreground">Not in this game</span>
          )}
        </span>
        {hasProblem ? (
          <span className="font-semibold text-destructive">Needs a fix</span>
        ) : null}
        <span className="flex items-center gap-1 pr-1 text-muted-foreground">
          Edit
          <ChevronRight
            className="size-4 transition-transform group-open:rotate-90"
            aria-hidden="true"
          />
        </span>
      </summary>
      <div className="grid gap-x-8 gap-y-5 pt-2 pb-5 lg:grid-cols-2">
        <NameField k={`${at}.name`} label="Name" className="max-w-xs" />
        <div className="max-w-xs self-end">
          <NumField k={`${at}.workers`}>People needed to run it</NumField>
        </div>
        <AmountFields
          legend="Uses each round"
          path={`${at}.upkeep`}
          ids={resources}
        />
        <AmountFields
          legend="Makes each round"
          hint="Below 0 takes away."
          path={`${at}.output`}
          ids={cityKeys}
        />
        {near ? (
          <>
            <Check
              checked={near.required}
              onChange={(v) => set(`${at}.adjacency.required`, v)}
              className="lg:col-span-2"
            >
              Must touch {nature}. If not ticked, it can stand anywhere and only
              gets the extras below next to {nature}.
            </Check>
            {held.length ? (
              <AmountFields
                legend={`Takes from the ${nature} each round`}
                path={`${at}.adjacency.draws`}
                ids={held}
              />
            ) : null}
            <AmountFields
              legend={`Adds to the ${nature} each round`}
              path={`${at}.adjacency.affects`}
              ids={affected}
            />
            <AmountFields
              legend={`Bonus next to ${nature}`}
              hint="On top of what it makes."
              path={`${at}.adjacency.bonusOutput`}
              ids={cityKeys}
            />
          </>
        ) : null}
      </div>
    </details>
  );
}
