import { STAT_IDS } from "@cs/shared";
import { wealthOf } from "@cs/engine";
import { icon, num, resourceName } from "../../look";
import { Change, CityDot, Panel } from "../../ui";
import { ReadyMark } from "./Header";
import { NumberCell } from "./NumberCell";
import { isRunning, playersOf, roundChange } from "./round";
import type { TabProps } from "./types";

// REQ-043, RULE-131: every city's numbers, editable in place.
export function CitiesTab({ live, act }: TabProps) {
  const { scenario, state, room } = live;
  const keys = [...STAT_IDS, ...scenario.resources.map((r) => r.id)];
  const { report } = state;
  const editable = isRunning(state.phase);
  return (
    <Panel title="Cities">
      <div className="-mx-4 overflow-x-auto px-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-muted-foreground">
              <th scope="col" className="py-2 pr-3 text-left font-medium">
                City
              </th>
              {keys.map((k) => (
                <th key={k} scope="col" className="px-1 py-2 font-medium">
                  <span aria-hidden="true" className="block text-base">
                    {icon(k)}
                  </span>
                  {resourceName(scenario, k)}
                </th>
              ))}
              <th scope="col" className="px-1 py-2 font-medium">
                <span aria-hidden="true" className="block text-base">
                  {icon("wealth")}
                </span>
                Wealth
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {scenario.cities.map((c) => {
              const city = state.cities[c.id];
              if (!city) return null;
              const values: Record<string, number> = {
                ...city.resources,
                ...city.stats,
              };
              const change = report && roundChange(report, c.id);
              const players = playersOf(room, c.id).length;
              return (
                <tr key={c.id}>
                  <th scope="row" className="py-2 pr-3 text-left font-semibold">
                    <span className="flex items-center gap-2">
                      <CityDot color={c.color} />
                      {c.name}
                    </span>
                    <span className="block pl-5 font-normal text-muted-foreground">
                      {city.ready ? (
                        <ReadyMark />
                      ) : players === 0 ? (
                        "No players"
                      ) : state.phase === "auction" ||
                        state.phase === "build" ? (
                        "Not ready"
                      ) : (
                        ""
                      )}
                    </span>
                  </th>
                  {keys.map((k) => (
                    <td key={k} className="px-1 py-2 text-center">
                      <NumberCell
                        value={values[k] ?? 0}
                        label={`${c.name}: ${resourceName(scenario, k)}`}
                        disabled={!editable}
                        onSave={(value) =>
                          act({
                            type: "adjustCity",
                            payload: { city: c.id, key: k, value },
                          })
                        }
                      />
                      {change ? (
                        <span className="block pt-0.5">
                          <Change
                            value={change[k] ?? 0}
                            goodWhenUp={k !== "pollution"}
                          />
                        </span>
                      ) : null}
                    </td>
                  ))}
                  <td className="px-1 py-2 text-center font-semibold tabular-nums">
                    <span className="grid h-10 place-items-center">
                      {num(wealthOf(city.resources))}
                    </span>
                    {change ? (
                      <span className="block pt-0.5">
                        <Change
                          value={wealthOf(
                            Object.fromEntries(
                              scenario.resources.map((r) => [
                                r.id,
                                change[r.id] ?? 0,
                              ]),
                            ),
                          )}
                        />
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm leading-5 text-muted-foreground">
        {report
          ? `The small numbers show what round ${report.round} changed. `
          : ""}
        {editable
          ? "Click a number to change it. Enter saves, Escape cancels. Fewer people can switch buildings off."
          : ""}
      </p>
    </Panel>
  );
}
