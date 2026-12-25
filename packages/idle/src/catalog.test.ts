import { describe, expect, it } from "vitest";
import {
  adminMessageSchema,
  catalogProblem,
  clientIntentSchema,
} from "./catalog.ts";

describe("event catalog", () => {
  it("accepts a well-formed event and refuses anything else", () => {
    expect(
      catalogProblem(
        {
          type: "market.bought",
          payload: { good: "wood", amount: 2, price: 3, total: 6 },
        },
        "accepted",
      ),
    ).toBeNull();
    expect(
      catalogProblem(
        { type: "market.bought", payload: { good: "gold" } },
        "accepted",
      ),
    ).toMatch(/market\.bought/);
    expect(
      catalogProblem(
        {
          type: "market.bought",
          payload: { good: "wood", amount: 2, price: 3, total: 6, name: "Ana" },
        },
        "accepted",
      ),
    ).not.toBeNull();
    expect(
      catalogProblem({ type: "made.up", payload: {} }, "accepted"),
    ).toMatch(/Unknown event type/);
    expect(
      catalogProblem({ type: "toString", payload: {} }, "accepted"),
    ).toMatch(/Unknown event type/);
  });

  it("checks rejected attempts as the intent that was refused", () => {
    const intent = { type: "upgrade", payload: { buildingId: "b9" } };
    expect(
      catalogProblem({ type: "upgrade", payload: { intent } }, "rejected"),
    ).toBeNull();
    expect(
      catalogProblem(
        { type: "upgrade", payload: { intent: { type: "upgrade" } } },
        "rejected",
      ),
    ).not.toBeNull();
    expect(
      catalogProblem({ type: "action.invalid", payload: {} }, "rejected"),
    ).toBeNull();
  });

  // Anything a client types can end up in the saved game or the log, where
  // Postgres jsonb refuses NUL and lone surrogates.
  it("refuses control and format characters in client text", () => {
    const ok = (intent: unknown) =>
      clientIntentSchema.safeParse(intent).success;
    expect(ok({ type: "reflect", payload: { season: 1, text: "hi" } })).toBe(
      true,
    );
    expect(
      ok({ type: "reflect", payload: { season: 1, text: "a\nb\tc" } }),
    ).toBe(true);
    for (const text of ["hi\u0000", "a\u202Eb", "\uDC00"]) {
      expect(ok({ type: "reflect", payload: { season: 1, text } })).toBe(false);
    }
    expect(ok({ type: "upgrade", payload: { buildingId: "b\u0000" } })).toBe(
      false,
    );
    expect(ok({ type: "acceptTrade", payload: { offerId: "o\n1" } })).toBe(
      false,
    );
  });
});

describe("teacher roster events (REQ-109)", () => {
  it("logs a rename and a lock without names", () => {
    expect(
      catalogProblem(
        { type: "teacher.player_renamed", payload: { playerId: "p1" } },
        "accepted",
      ),
    ).toBeNull();
    expect(
      catalogProblem(
        {
          type: "teacher.player_renamed",
          payload: { playerId: "p1", name: "Bo" },
        },
        "accepted",
      ),
    ).not.toBeNull();
    expect(
      catalogProblem(
        {
          type: "teacher.room_locked",
          payload: { before: false, after: true },
        },
        "accepted",
      ),
    ).toBeNull();
  });

  it("checks a refused roster change without the typed name (EVT-039)", () => {
    const rejected = (payload: unknown, type = "renamePlayer") =>
      catalogProblem({ type, payload }, "rejected");
    expect(
      rejected({ change: { type: "renamePlayer", playerId: "p1" } }),
    ).toBeNull();
    expect(
      rejected({
        change: { type: "renamePlayer", playerId: "p1", name: "Bo" },
      }),
    ).not.toBeNull();
    expect(
      rejected(
        { change: { type: "movePlayer", playerId: "p1", cityId: "red" } },
        "movePlayer",
      ),
    ).toBeNull();
    expect(
      rejected(
        { change: { type: "removePlayer", playerId: "p1" } },
        "removePlayer",
      ),
    ).toBeNull();
  });

  it("checks a refused join as an empty player.joined (EVT-040)", () => {
    expect(
      catalogProblem({ type: "player.joined", payload: {} }, "rejected"),
    ).toBeNull();
    expect(
      catalogProblem(
        { type: "player.joined", payload: { name: "Ana" } },
        "rejected",
      ),
    ).not.toBeNull();
  });

  it("validates a teacher's roster change before it is used (ARCH-081)", () => {
    const ok = (value: unknown) => adminMessageSchema.safeParse(value).success;
    expect(ok({ type: "renamePlayer", playerId: "p1", name: "Bo" })).toBe(true);
    expect(ok({ type: "renamePlayer", playerId: "p1" })).toBe(false);
    expect(
      ok({ type: "renamePlayer", playerId: "p1", name: "x".repeat(65) }),
    ).toBe(false);
    expect(ok({ type: "lockRoom", playerId: "p1" })).toBe(false);
  });
});
