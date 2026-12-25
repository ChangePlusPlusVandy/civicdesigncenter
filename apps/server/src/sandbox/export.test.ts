import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  createGame,
  getMap,
  reduce,
  type IdleState,
  type LoggedEvent,
  type RosterEntry,
} from "@cs/idle";
import { createApp } from "../app.ts";
import { csvLine } from "../csv.ts";
import { exportCsv, exportJson, logJson } from "./export.ts";
import { Sandbox } from "./index.ts";
import { hashToken } from "./room.ts";
import { EVENT_PAGE, MemoryStore } from "./store.ts";

async function text(pieces: AsyncIterable<string>): Promise<string> {
  let out = "";
  for await (const piece of pieces) out += piece;
  return out;
}

// A log row with text a spreadsheet would run as a formula.
const row = (seq: number): LoggedEvent => ({
  seq,
  tick: seq % 7,
  at: 1_700_000_000_000 + seq,
  actor: seq % 3 ? "player" : "system",
  participantId: seq % 3 ? `=p${seq % 4}` : undefined,
  city: seq % 2 ? "red" : undefined,
  type: "building.built",
  outcome: seq % 5 ? "accepted" : "rejected",
  errorCode: seq % 5 ? undefined : "NOT_ENOUGH",
  payload: { note: `say "hi", ${seq}\n`, list: [seq, { deep: true }] },
});

function playedGame(): IdleState {
  let state = createGame(2, "nashville");
  const step = (
    actor: Parameters<typeof reduce>[1],
    intent: Parameters<typeof reduce>[2],
  ) => {
    const result = reduce(state, actor, intent);
    if (!result.ok) throw new Error(result.error.message);
    state = result.state;
  };
  step({ kind: "teacher" }, { type: "start" });
  for (let i = 0; i < 6; i++) step({ kind: "system" }, { type: "tick" });
  step(
    { kind: "player", cityId: "red", participantId: "p1" },
    {
      type: "reflect",
      payload: { season: 1, text: '=HYPERLINK("x") said "share", ok' },
    },
  );
  return state;
}

const roster: RosterEntry[] = [
  {
    playerId: "p1",
    name: "Ana",
    cityId: "red",
    contribution: {
      builds: 2,
      upgrades: 0,
      trades: 1,
      market: 0,
      votes: 1,
      reflections: 1,
      policies: 3,
      civic: 2,
    },
  },
];

describe("exportCsv", () => {
  it("lists each student's activity by name and city", async () => {
    const csv = await text(exportCsv("activity", playedGame(), roster, []));
    expect(csv.split("\r\n")[0]).toBe(
      "student,city,builds,upgrades,trades,market_deals,votes,reflections,policy_changes,civic_actions",
    );
    expect(csv).toContain("Ana,Germantown,2,0,1,0,1,1,3,2");
  });

  it("escapes quotes and commas and defuses spreadsheet formulas", async () => {
    const csv = await text(exportCsv("reflections", playedGame(), roster, []));
    expect(csv).toContain(
      `1,Germantown,Ana,6,"'=HYPERLINK(""x"") said ""share"", ok"`,
    );
  });

  it("keeps the research log pseudonymous", async () => {
    const csv = await text(
      exportCsv("events", playedGame(), roster, [
        {
          seq: 1,
          tick: 0,
          at: 0,
          actor: "player",
          participantId: "p1",
          city: "red",
          type: "building.built",
          outcome: "accepted",
          payload: {},
        },
      ]),
    );
    expect(csv).toContain("p1,Germantown,building.built,accepted");
    expect(csv).not.toContain("Ana");
  });

  it("includes city trend samples", async () => {
    const csv = await text(exportCsv("cities", playedGame(), roster, []));
    expect(csv).toContain("sample,Germantown,,5,");
  });
});

describe("streamed JSON", () => {
  it("writes the same text as JSON.stringify", async () => {
    const fields = { code: "ABCDE", state: { a: [1, { b: null }] } };
    for (const events of [[], [row(1)], [row(1), row(2), row(3)]]) {
      expect(await text(exportJson(fields, events))).toBe(
        JSON.stringify({ ...fields, events }, null, 2),
      );
      expect(await text(logJson(events))).toBe(JSON.stringify(events));
    }
  });
});

describe("export routes", () => {
  const cleanup: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const step of cleanup.splice(0)) await step();
  });

  it("only lets the game's teacher download, as a named attachment", async () => {
    const sandbox = new Sandbox({ tickMs: 0 });
    const server = createServer(createApp({ sandbox }));
    sandbox.attach(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    cleanup.push(
      () => sandbox.close(),
      () => new Promise<void>((resolve) => server.close(() => resolve())),
    );
    const base = `http://localhost:${(server.address() as AddressInfo).port}/api/sandbox`;

    const created = (await (
      await fetch(`${base}/games`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      })
    ).json()) as { code: string; teacherToken: string };
    const auth = { authorization: `Bearer ${created.teacherToken}` };

    expect(
      (await fetch(`${base}/games/${created.code}/export/activity.csv`)).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${base}/games/${created.code}/export/secrets.csv`, {
          headers: auth,
        })
      ).status,
    ).toBe(404);

    const csv = await fetch(
      `${base}/games/${created.code}/export/activity.csv`,
      { headers: auth },
    );
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect(csv.headers.get("content-disposition")).toContain(
      `citysettlers-${created.code}-activity.csv`,
    );

    const json = await fetch(`${base}/games/${created.code}/export/all.json`, {
      headers: auth,
    });
    const body = (await json.json()) as { code: string; state: IdleState };
    expect(body.code).toBe(created.code);
    expect(body.state.mapId).toBe("classic");
  });

  it("streams a log longer than one page exactly as before", async () => {
    const count = EVENT_PAGE * 2 + 34;
    const events = Array.from({ length: count }, (_, i) => row(i + 1));
    const store = new MemoryStore();
    const token = "teacher-token";
    const state: IdleState = { ...createGame(2, "classic"), phase: "ended" };
    await store.saveGame({
      code: "ABCDE",
      state,
      version: 9,
      teacherTokenHash: hashToken(token),
      players: [],
      contributions: {},
      seq: count,
      lastActivity: Date.now(),
    });
    await store.appendEvents("ABCDE", events);
    const sandbox = await Sandbox.open({ store, tickMs: 0 });
    const server = createServer(createApp({ sandbox }));
    sandbox.attach(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    cleanup.push(
      () => sandbox.close(),
      () => new Promise<void>((resolve) => server.close(() => resolve())),
    );
    const base = `http://localhost:${(server.address() as AddressInfo).port}/api/sandbox/games/ABCDE`;
    const auth = { authorization: `Bearer ${token}` };

    for (const path of ["/log", "/export/all.json", "/export/events.csv"])
      expect((await fetch(`${base}${path}`)).status).toBe(404);

    const log = await fetch(`${base}/log`, { headers: auth });
    expect(log.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(await log.text()).toBe(JSON.stringify(events));

    const all = await fetch(`${base}/export/all.json`, { headers: auth });
    expect(all.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(all.headers.get("content-disposition")).toBe(
      "attachment; filename=citysettlers-ABCDE.json",
    );
    const body = await all.text();
    const parsed = JSON.parse(body) as {
      exportedAt: string;
      state: IdleState;
      roster: RosterEntry[];
    };
    expect(parsed.state).toEqual(state);
    expect(body).toBe(
      JSON.stringify(
        {
          code: "ABCDE",
          exportedAt: parsed.exportedAt,
          state: parsed.state,
          roster: parsed.roster,
          events,
        },
        null,
        2,
      ),
    );

    const csv = await fetch(`${base}/export/events.csv`, { headers: auth });
    expect(csv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(csv.headers.get("content-disposition")).toBe(
      "attachment; filename=citysettlers-ABCDE-events.csv",
    );
    const cityName = (id: string) =>
      getMap("classic").cities.find((c) => c.id === id)?.name ?? id;
    const expected = [
      [
        "seq",
        "day",
        "time",
        "actor",
        "participant_id",
        "city",
        "type",
        "outcome",
        "error_code",
        "payload",
      ],
      ...events.map((e) => [
        e.seq,
        e.tick,
        new Date(e.at).toISOString(),
        e.actor,
        e.participantId,
        e.city ? cityName(e.city) : "",
        e.type,
        e.outcome,
        e.errorCode,
        JSON.stringify(e.payload),
      ]),
    ]
      .map(csvLine)
      .join("");
    const got = await csv.text();
    expect(got).toBe(expected);
    expect(got).toContain(",'=p1,");
  });
});
