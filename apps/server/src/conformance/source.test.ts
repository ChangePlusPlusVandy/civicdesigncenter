// Conformance: requirements about the source tree itself — package layout,
// imports, configuration and the event catalog (ARCHITECTURE §3, §7, §9, §10;
// EVENTS §2, §5).

import { readdirSync, readFileSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { eventPayloads, eventTypes } from "@cs/shared/catalog";
import { parseEvent } from "../db/log.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

// Source files under `dir`, without tests.
function sources(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name);
      if (name === "node_modules" || name === "dist") continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
        out.push(path);
    }
  };
  walk(join(root, dir));
  return out;
}

// Module specifiers a file imports or re-exports.
const importsOf = (code: string) =>
  [
    ...code.matchAll(
      /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g,
    ),
  ].map((m) => (m[1] ?? m[2])!);

const packages = ["engine", "shared", "idle"];

describe("repository layout (ARCHITECTURE §3)", () => {
  it("ARCH-001: internal packages export TypeScript source, and the server build bundles them", async () => {
    for (const name of packages) {
      const pkg = JSON.parse(read(`packages/${name}/package.json`)) as {
        name: string;
        exports: Record<string, string>;
        main?: string;
      };
      expect(pkg.name).toBe(`@cs/${name}`);
      expect(pkg.main).toBeUndefined();
      for (const target of Object.values(pkg.exports)) {
        expect(target, pkg.name).toMatch(/^\.\/src\/.+\.ts$/);
      }
    }
    const { default: tsup } = (await import("../../tsup.config.ts")) as {
      default: { noExternal: RegExp[] };
    };
    for (const name of packages) {
      expect(tsup.noExternal.some((r) => r.test(`@cs/${name}`))).toBe(true);
    }
  });

  it("ARCH-002: the engine imports no app and does no I/O; shared imports no Node-only module", () => {
    const builtins = new Set(
      builtinModules.flatMap((m) => [m, `node:${m}`, m.split("/")[0]!]),
    );
    const engine = sources("packages/engine/src").filter(
      (f) => !f.endsWith("test-helpers.ts"),
    );
    expect(engine.length).toBeGreaterThan(5);
    for (const file of engine) {
      const code = readFileSync(file, "utf8");
      for (const spec of importsOf(code)) {
        expect(spec, relative(root, file)).toMatch(
          /^(\.\/|\.\.\/|@cs\/shared)/,
        );
        expect(spec).not.toMatch(/apps\//);
      }
      const live = code
        .split("\n")
        .filter((l) => !l.trim().startsWith("//"))
        .join("\n");
      expect(live, relative(root, file)).not.toMatch(
        /\bfetch\(|\bprocess\.|\bconsole\.|\brequire\(|XMLHttpRequest|WebSocket|localStorage/,
      );
    }
    const shared = sources("packages/shared/src");
    expect(shared.length).toBeGreaterThan(3);
    for (const file of shared) {
      for (const spec of importsOf(readFileSync(file, "utf8"))) {
        expect(builtins.has(spec), `${relative(root, file)}: ${spec}`).toBe(
          false,
        );
        expect(spec).not.toMatch(/^(apps\/|\.\.\/\.\.\/apps)/);
      }
    }
  });
});

describe("persistence (ARCHITECTURE §7)", () => {
  it("ARCH-056: drizzle-kit and the migrations leave the sandbox_* tables alone", async () => {
    const { default: config } = (await import("../../drizzle.config.ts")) as {
      default: { tablesFilter: string[] };
    };
    expect(config.tablesFilter).toContain("!sandbox_*");
    const dir = join(root, "apps/server/drizzle");
    const files = [
      ...readdirSync(dir).map((f) => join(dir, f)),
      ...readdirSync(join(dir, "meta")).map((f) => join(dir, "meta", f)),
    ].filter((f) => /\.(sql|json)$/.test(f));
    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/sandbox_/);
    }
  });
});

describe("configuration (ARCHITECTURE §9, §10)", () => {
  // Set by the platform or the test runner, not by this project.
  const PLATFORM = new Set(["NODE_ENV", "CI", "DEV", "PROD", "MODE"]);
  const files = [
    ...sources("apps/server/src"),
    ...sources("apps/server/scripts"),
    ...sources("apps/web/src"),
    ...packages.flatMap((p) => sources(`packages/${p}/src`)),
    join(root, "apps/server/drizzle.config.ts"),
  ].filter((f) => !f.includes("/conformance/"));

  it("ARCH-074: every configuration variable the code reads is listed in .env.example", () => {
    const listed = new Set(
      [...read(".env.example").matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(
        (m) => m[1]!,
      ),
    );
    const used = new Set<string>();
    for (const file of files) {
      const code = readFileSync(file, "utf8");
      for (const m of code.matchAll(
        /(?:process\.env|import\.meta\.env)(?:\.([A-Z][A-Z0-9_]*)|\[["']([A-Z][A-Z0-9_]*)["']\])/g,
      )) {
        used.add((m[1] ?? m[2])!);
      }
      for (const m of code.matchAll(/\{([^}]*)\}\s*=\s*process\.env/g)) {
        for (const name of m[1]!.split(",")) used.add(name.trim());
      }
    }
    expect(used.size).toBeGreaterThan(5);
    const missing = [...used].filter((v) => !PLATFORM.has(v) && !listed.has(v));
    expect(missing).toEqual([]);
  });

  it("ARCH-083: credentials and secrets come from the environment", () => {
    const server = read("apps/server/src/index.ts");
    for (const name of [
      "SESSION_SECRET",
      "TEACHER_INVITE_CODE",
      "DATABASE_URL",
    ]) {
      expect(server).toContain(`process.env.${name}`);
    }
    expect(server).toMatch(
      /\{\s*GOOGLE_CLIENT_ID,\s*GOOGLE_CLIENT_SECRET\s*\}\s*=\s*process\.env/,
    );
    expect(read("apps/server/src/db/index.ts")).toContain(
      "process.env.DATABASE_URL",
    );
    // The one literal is the development default from .env.example, which
    // production refuses (ARCH-036).
    expect(read(".env.example")).toContain("SESSION_SECRET=dev-only-change-me");
    for (const file of files) {
      const code = readFileSync(file, "utf8").replaceAll(
        '"dev-only-change-me"',
        "",
      );
      // A connection string with a password, or a private key.
      expect(code, relative(root, file)).not.toMatch(
        /\w+:\/\/[^\s/:"'`@]+:[^\s/"'`@]+@|-----BEGIN [A-Z ]*PRIVATE KEY/,
      );
      expect(code, relative(root, file)).not.toMatch(
        /(secret|password|apiKey|clientSecret)\s*[:=]\s*["'`](?![^"'`]*\$\{)[^"'`]{8,}["'`]/i,
      );
    }
  });
});

describe("event catalog (EVENTS §2, §5)", () => {
  // EVENTS.md §5: `type` and its LC2 key (`acts`).
  const doc = read("docs/agents/EVENTS.md");
  const section = doc.slice(
    doc.indexOf("## 5. Event types"),
    doc.indexOf("### 5.1"),
  );
  const table = [
    ...section.matchAll(
      /^\| `([a-z_]+\.[a-z_.]+)`\s*\|[^|]*\|[^|]*\|[^|]*\|\s*([^|]+?)\s*\|/gm,
    ),
  ].map((m) => ({ type: m[1]!, lc2: m[2]! }));

  it("EVT-009: every live LC2 `acts` key has an event type, and the catalog has every type of EVENTS §5", () => {
    expect([...table.map((r) => r.type)].sort()).toEqual(
      [...eventTypes].sort(),
    );
    // EVENTS §6.1: the live LC2 keys.
    const lc2Keys = [
      "BidAct",
      "bidCommit",
      "addBuilding",
      "BuildingAcquire",
      "buildingPlace",
      "removeBuilding",
      "buildingToggle",
      "tradeResource",
      "buildingRun",
      "cityStatUpdate",
    ];
    for (const key of lc2Keys) {
      const row = table.find((r) => r.lc2 === `\`${key}\``);
      expect(row, key).toBeDefined();
      expect(eventTypes).toContain(row!.type);
    }
    // That each type is emitted is the parity test in game/main.test.ts (#65).
  });

  it("EVT-027: the catalog checks payload shape, not game rules", () => {
    // Values no game would accept: a gift to oneself of more than one holds,
    // a bid on a lot that does not exist far beyond the bidder's resources.
    const gift = {
      fromTeam: "red",
      toTeam: "red",
      resource: "unobtainium",
      amount: 1_000_000,
      fromBefore: 0,
      toBefore: 0,
    };
    expect(eventPayloads["trade.gift_sent"].parse(gift)).toEqual(gift);
    const bid = {
      team: "nowhere",
      lot: "no-such-lot",
      resource: "unobtainium",
      before: 0,
      after: 0,
      delta: 0,
      requested: 1_000_000,
    };
    expect(eventPayloads["auction.bid_changed"].parse(bid)).toEqual(bid);
    const row = {
      game_id: 1,
      seq: 1,
      version: 0,
      round: 1,
      phase: "lobby",
      server_timestamp: new Date(),
      actor_type: "player",
      participant_id: "00000000-0000-4000-8000-000000000000",
      teacher_id: null,
      team_id: 1,
      outcome: "rejected",
      error_code: "WRONG_PHASE",
      client_action_id: "1",
      schema_version: 2,
    };
    expect(
      parseEvent({ ...row, type: "auction.bid_changed", payload: bid }).type,
    ).toBe("auction.bid_changed");
    // A wrong shape is still refused.
    expect(() =>
      eventPayloads["trade.gift_sent"].parse({ ...gift, amount: "lots" }),
    ).toThrow();
  });
});
