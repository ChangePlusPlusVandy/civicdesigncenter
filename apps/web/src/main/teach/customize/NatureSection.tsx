import type { FeatureDef, RegrowthPenalty } from "@cs/shared";
import { icon, kindLook, resourceName } from "../../look";
import { fieldId, useEditor } from "./editor";
import { Num, Sentence } from "./fields";

const percent = (factor: number) => {
  const n = Math.round((factor - 1) * 100);
  return n === 0 ? "stays the same" : n > 0 ? `grows ${n}%` : `shrinks ${-n}%`;
};

export function NatureSection() {
  const { scenario } = useEditor();
  return (
    <div>
      <p className="max-w-prose text-sm leading-6 text-muted-foreground">
        All cities share nature. After each round, what is left is multiplied by
        its growth: ×1 stays the same, ×1.1 adds a tenth, ×0.5 halves it.
      </p>
      <div className="mt-2 divide-y">
        {scenario.features
          .filter((f) => Object.keys(f.stocks).length > 0)
          .map((f) => (
            <section key={f.id} aria-label={f.name} className="py-4">
              <h3 className="font-semibold">
                <span aria-hidden="true">{kindLook(f.kind).icon}</span> {f.name}
              </h3>
              <div className="mt-1 grid gap-x-10 lg:grid-cols-2">
                {Object.keys(f.stocks).map((stock) => (
                  <Stock key={stock} feature={f} stock={stock} />
                ))}
              </div>
            </section>
          ))}
      </div>
    </div>
  );
}

function Stock({ feature, stock }: { feature: FeatureDef; stock: string }) {
  const { scenario } = useEditor();
  const at = `features.${feature.id}`;
  const rule = feature.regrowth[stock];
  return (
    <div className="pt-2">
      <div className="flex min-h-10 items-start gap-3">
        <label
          htmlFor={fieldId(`${at}.stocks.${stock}`)}
          className="w-32 py-2.5 text-sm leading-5 font-medium"
        >
          <span aria-hidden="true">{icon(stock)}</span>{" "}
          {resourceName(scenario, stock)} at start
        </label>
        <Num k={`${at}.stocks.${stock}`} />
      </div>
      {rule ? (
        <>
          <Sentence>
            Each round × <Num k={`${at}.regrowth.${stock}.base`} />{" "}
            {Number.isFinite(rule.base) ? (
              <span className="text-muted-foreground">
                ({percent(rule.base)})
              </span>
            ) : null}
            , at worst × <Num k={`${at}.regrowth.${stock}.min`} />
          </Sentence>
          {rule.penalties.map((penalty, i) => (
            <Penalty
              key={i}
              at={`${at}.regrowth.${stock}.penalties.${i}`}
              penalty={penalty}
              feature={feature}
            />
          ))}
        </>
      ) : (
        <p className="py-2 text-sm text-muted-foreground">
          Never grows back. When it is gone, it is gone.
        </p>
      )}
    </div>
  );
}

// RULE-089 in words.
function Penalty({
  at,
  penalty,
  feature,
}: {
  at: string;
  penalty: RegrowthPenalty;
  feature: FeatureDef;
}) {
  const { scenario } = useEditor();
  switch (penalty.kind) {
    case "stock":
      return (
        <Sentence>
          Growth drops by <Num k={`${at}.perUnit`} /> for each{" "}
          {resourceName(scenario, penalty.stock).toLowerCase()} in{" "}
          {feature.name}.
        </Sentence>
      );
    case "city-pollution":
      return (
        <Sentence>
          When cities next to it have more than <Num k={`${at}.above`} />{" "}
          pollution together, growth drops by <Num k={`${at}.step`} /> for every{" "}
          <Num k={`${at}.divisor`} /> of it.
        </Sentence>
      );
    case "low-stock":
      return (
        <Sentence>
          With less than <Num k={`${at}.below`} />{" "}
          {resourceName(scenario, penalty.stock).toLowerCase()} left, growth
          drops to its slowest.
        </Sentence>
      );
  }
}
