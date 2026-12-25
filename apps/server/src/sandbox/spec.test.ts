// The sandbox's event catalog and its spec must list the same event types,
// and no requirement ID is defined twice.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EVENT_SCHEMAS, clientIntentSchema } from "@cs/idle";

const doc = (name: string) =>
  readFileSync(new URL(`../../../../docs/${name}`, import.meta.url), "utf8");

describe("docs/EVENTS.md §7", () => {
  it("lists every event type in the catalog, and no others", () => {
    const spec = doc("EVENTS.md");
    const section = spec.slice(spec.indexOf("## 7."));
    const documented = [
      ...section.matchAll(/^\| `([a-z_]+\.[a-z_.]+)` /gm),
    ].map((match) => match[1]);
    expect(new Set(documented)).toEqual(new Set(Object.keys(EVENT_SCHEMAS)));
    // Each exactly once.
    expect(documented.length).toBe(new Set(documented).size);
  });

  it("lists every intent in the catalog once, and no others", () => {
    const spec = doc("EVENTS.md");
    const section = spec.slice(spec.indexOf("### 7.3"));
    // Intent names have no dot; the event table's header is `type`.
    const documented = [...section.matchAll(/^\| `([a-zA-Z]+)` /gm)]
      .map((match) => match[1])
      .filter((name) => name !== "type");
    const intents = clientIntentSchema.options.map(
      (option) => option.shape.type.value,
    );
    expect([...documented].sort()).toEqual([...intents].sort());
    for (const pinned of [
      "upgradeAll",
      "contribute",
      "research",
      "buyLand",
      "tapMoment",
      "setCityPolicy",
      "lockRoom",
    ])
      expect(documented.filter((type) => type === pinned)).toHaveLength(1);
  });
});

describe("requirement IDs", () => {
  it.each(["EVENTS.md", "ARCHITECTURE.md"])("are unique in %s", (name) => {
    const defined = [...doc(name).matchAll(/^- ([A-Z]+-\d{3}):/gm)].map(
      (match) => match[1],
    );
    expect(defined.length).toBeGreaterThan(0);
    expect(defined.filter((id, i) => defined.indexOf(id) !== i)).toEqual([]);
  });
});
