import { icon, kindLook, resourceName } from "../../look";
import { Change, Panel } from "../../ui";
import { NumberCell } from "./NumberCell";
import { isRunning } from "./round";
import type { TabProps } from "./types";

// RULE-134, RULE-087: shared nature and how it grew.
export function NatureTab({ live: { scenario, state }, act }: TabProps) {
  const editable = isRunning(state.phase);
  const { report } = state;
  const features = scenario.features.filter(
    (f) => Object.keys(f.stocks).length > 0,
  );
  return (
    <Panel title="Nature">
      <div className="-mx-4 overflow-x-auto px-4">
        <table className="w-full max-w-3xl text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-3 font-medium">
                Place
              </th>
              <th scope="col" className="px-2 py-2 font-medium">
                Holds
              </th>
              <th scope="col" className="px-2 py-2 text-center font-medium">
                Now
              </th>
              {report ? (
                <>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    Buildings
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    Growth
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    Regrown
                  </th>
                </>
              ) : null}
            </tr>
          </thead>
          {features.map((f) => {
            const stocks = state.features[f.id]?.stocks ?? {};
            const change = report?.features.find((c) => c.feature === f.id);
            return (
              <tbody key={f.id} className="border-b last:border-b-0">
                {Object.keys(f.stocks).map((stock, i) => {
                  const harvest = (report?.runs ?? [])
                    .filter((r) => r.feature === f.id)
                    .reduce(
                      (sum, r) =>
                        sum +
                        (r.natureAfter[stock] ?? 0) -
                        (r.natureBefore[stock] ?? 0),
                      0,
                    );
                  const factor = change?.factors[stock];
                  const up = stock !== "pollution";
                  return (
                    <tr key={stock}>
                      {i === 0 ? (
                        <th
                          scope="rowgroup"
                          rowSpan={Object.keys(f.stocks).length}
                          className="py-3.5 pr-3 text-left align-top font-semibold"
                        >
                          <span aria-hidden="true">
                            {kindLook(f.kind).icon}
                          </span>{" "}
                          {f.name}
                        </th>
                      ) : null}
                      <th scope="row" className="px-2 text-left font-normal">
                        <span aria-hidden="true">{icon(stock)}</span>{" "}
                        {resourceName(scenario, stock)}
                      </th>
                      <td className="px-2 py-1 text-center">
                        <NumberCell
                          value={stocks[stock] ?? 0}
                          label={`${f.name}: ${resourceName(scenario, stock)}`}
                          disabled={!editable}
                          onSave={(value) =>
                            act({
                              type: "adjustFeature",
                              payload: { feature: f.id, stock, value },
                            })
                          }
                        />
                      </td>
                      {report ? (
                        <>
                          <td className="px-2 text-right">
                            <Change value={harvest} goodWhenUp={up} />
                          </td>
                          <td className="px-2 text-right tabular-nums">
                            {factor === undefined
                              ? "none"
                              : `×${Math.round(factor * 100) / 100}`}
                          </td>
                          <td className="px-2 text-right">
                            <Change
                              value={
                                (change?.after[stock] ?? 0) -
                                (change?.before[stock] ?? 0)
                              }
                              goodWhenUp={up}
                            />
                          </td>
                        </>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>
      <p className="mt-3 max-w-prose text-sm leading-5 text-muted-foreground">
        {report
          ? `The last three columns are from round ${report.round}: what buildings took or added, what the rest was multiplied by, and what that gave. `
          : ""}
        {editable
          ? "Click a number to change it. Enter saves, Escape cancels."
          : ""}
      </p>
    </Panel>
  );
}
