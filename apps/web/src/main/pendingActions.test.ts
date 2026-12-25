import { describe, expect, it } from "vitest";
import type { ClientIntent } from "@cs/shared";
import { closedError, HOLD_MS, PendingActions } from "./pendingActions";

const gift: ClientIntent = {
  type: "giftResource",
  payload: { to: "green", resource: "wood", amount: 2 },
};
const ready: ClientIntent = { type: "setReady", payload: { ready: true } };
const TIMEOUT = { ok: false, code: "TIMEOUT" } as const;

function pending() {
  let n = 0;
  return new PendingActions(() => `id-${++n}`);
}

describe("PendingActions (ARCH-012, ARCH-039)", () => {
  it("gives each answered action a new id", () => {
    const p = pending();
    const first = p.message(gift);
    expect(first).toEqual({ ...gift, clientActionId: "id-1" });
    p.settle(first, { ok: true, version: 4 });
    expect(p.message(gift).clientActionId).toBe("id-2");
  });

  it("keeps the id of an action that timed out for the retry", () => {
    const p = pending();
    const first = p.message(gift);
    p.settle(first, TIMEOUT);
    // The student presses the same button again: same id, so the server
    // returns the first result if the first try landed.
    const retry = p.message(gift);
    expect(retry.clientActionId).toBe(first.clientActionId);
    // Another action is unaffected.
    expect(p.message(ready).clientActionId).toBe("id-2");
    // Once the retry is answered, the next try is a new action.
    p.settle(retry, { ok: false, code: "NOT_ENOUGH" });
    expect(p.message(gift).clientActionId).toBe("id-3");
  });

  it("ignores a late answer for an id it no longer holds", () => {
    const p = pending();
    const first = p.message(gift);
    p.settle(first, { ok: true, version: 1 });
    const second = p.message(gift);
    p.settle(second, TIMEOUT);
    p.settle(first, { ok: true, version: 1 });
    expect(p.message(gift).clientActionId).toBe(second.clientActionId);
  });

  it("resends, once and in order, only actions a disconnect cut off", () => {
    const p = pending();
    const slow = p.message(ready);
    p.settle(slow, TIMEOUT); // the clock ran out while connected
    const a = p.message(gift);
    p.settle(a, TIMEOUT, true);
    const b = p.message({
      type: "placeBid",
      payload: { lot: "lot-1", amount: 3 },
    });
    p.settle(b, TIMEOUT, true);

    expect(p.toResend()).toEqual([a, b]);
    // Given up after one resend, but the ids stay held until answered.
    expect(p.toResend()).toEqual([]);
    p.settle(a, TIMEOUT);
    expect(p.toResend()).toEqual([]);
    expect(p.message(gift).clientActionId).toBe(a.clientActionId);
    p.settle(b, { ok: true, version: 9 });
    expect(p.message(ready).clientActionId).toBe(slow.clientActionId);
  });

  it("lets go after 30 s: the same action is then a new one", () => {
    let time = 0;
    let n = 0;
    const p = new PendingActions(
      () => `id-${++n}`,
      () => time,
    );
    p.settle(p.message(gift), TIMEOUT, true);
    time = HOLD_MS;
    expect(p.message(gift).clientActionId).toBe("id-1");
    time = HOLD_MS + 1;
    // A laptop that slept does not send old actions when it wakes.
    expect(p.toResend()).toEqual([]);
    const later = p.message(gift);
    expect(later.clientActionId).toBe("id-2");
    // The new action is held in its turn.
    p.settle(later, TIMEOUT);
    expect(p.message(gift).clientActionId).toBe("id-2");
  });

  it("resets a seat again on retry, since only a first ack has the PIN", () => {
    const p = pending();
    const reset: ClientIntent = {
      type: "resetSeat",
      payload: { participant: "00000000-0000-4000-8000-000000000001" },
    };
    p.settle(p.message(reset), TIMEOUT, true);
    expect(p.toResend()).toEqual([]);
    expect(p.message(reset).clientActionId).toBe("id-2");
  });

  it("does not hold more than 20 actions", () => {
    const p = pending();
    const first = p.message(gift);
    p.settle(first, TIMEOUT, true);
    for (let i = 0; i < 20; i++) {
      const intent: ClientIntent = {
        type: "giftResource",
        payload: { to: "green", resource: "wood", amount: 10 + i },
      };
      p.settle(p.message(intent), TIMEOUT, true);
    }
    expect(p.message(gift).clientActionId).not.toBe(first.clientActionId);
    expect(p.toResend()).toHaveLength(20);
  });
});

describe("closedError (ARCH-038)", () => {
  it("shows the reason the server gave", () => {
    expect(closedError({ reason: "KICKED" })).toBe("KICKED");
    expect(closedError({ reason: "SEAT_RESET" })).toBe("SEAT_RESET");
    expect(closedError({ reason: "REPLACED" })).toBe("REPLACED");
  });

  it("falls back to REPLACED without a known reason", () => {
    expect(closedError(null)).toBe("REPLACED");
    expect(closedError({ reason: "NOPE" })).toBe("REPLACED");
    expect(closedError("KICKED")).toBe("REPLACED");
  });
});
