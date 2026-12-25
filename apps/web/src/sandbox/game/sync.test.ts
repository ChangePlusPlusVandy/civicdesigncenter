import { describe, expect, it } from "vitest";
import type { LoggedEvent, Projection } from "@cs/idle";
import { addEvents, nextState } from "./sync";

const row = (seq: number, type = "market.sold"): LoggedEvent => ({
  seq,
  type,
  tick: seq,
  at: seq,
  actor: "player",
  outcome: "accepted",
  payload: {},
});
const state = (version: number) => ({ version }) as Projection;

describe("addEvents", () => {
  it("doesn't repeat the rows the server resends on reconnect", () => {
    const before = [1, 2, 3, 4].map((seq) => row(seq));
    // Reconnected: the server sends its last few rows, two of them new.
    const after = addEvents(
      before,
      [3, 4, 5, 6].map((seq) => row(seq)),
      true,
      200,
    );
    expect(after.map((r) => r.seq)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("replaces rows a restarted server never saved", () => {
    const before = [1, 2, 3].map((seq) => row(seq, "old"));
    const after = addEvents(before, [row(2, "new"), row(3, "new")], true, 200);
    expect(after.map((r) => `${r.seq}${r.type}`)).toEqual([
      "1old",
      "2new",
      "3new",
    ]);
  });

  it("appends live rows and keeps at most max", () => {
    expect(addEvents([row(1)], [], true, 200)).toEqual([row(1)]);
    const after = addEvents([row(1), row(2)], [row(3)], false, 2);
    expect(after.map((r) => r.seq)).toEqual([2, 3]);
  });
});

describe("nextState", () => {
  it("ignores an older projection on the same connection", () => {
    expect(nextState(state(5), state(4), false).version).toBe(5);
    expect(nextState(state(5), state(6), false).version).toBe(6);
  });

  it("takes the first projection of a new connection, even an older one", () => {
    // The server restarted from a save a second behind this tab.
    expect(nextState(state(9), state(7), true).version).toBe(7);
  });
});
