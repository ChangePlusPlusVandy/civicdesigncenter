// useRoom against a stand-in socket: which projections it keeps.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GAME_SOCKET_EVENTS } from "@cs/shared";
import type { HookRunner } from "./test-hooks";
import { useRoom } from "./useRoom";

const fake = vi.hoisted(() => ({
  hooks: null as unknown as HookRunner,
  handlers: new Map<string, ((...args: unknown[]) => void)[]>(),
}));

vi.mock("react", async (importOriginal) => {
  const { hookRunner } = await import("./test-hooks");
  fake.hooks = hookRunner();
  return { ...(await importOriginal<object>()), ...fake.hooks.mocks };
});

vi.mock("socket.io-client", () => ({
  io: () => ({
    on(event: string, handler: (...args: unknown[]) => void) {
      fake.handlers.set(event, [...(fake.handlers.get(event) ?? []), handler]);
    },
    connect() {},
    disconnect() {},
    active: true,
    connected: true,
  }),
}));

const emit = (event: string, ...args: unknown[]) => {
  for (const handler of fake.handlers.get(event) ?? []) handler(...args);
};
const auth = { token: "t" };
const room = { roomCode: "ABCD", locked: false, counts: {}, players: [] };
const message = (version: number, mark: string) => ({
  version,
  state: { mark },
  room,
});

beforeEach(() => fake.handlers.clear());
afterEach(() => fake.hooks.unmount());

describe("useRoom (ARCHITECTURE §5)", () => {
  it("ARCH-022: discards a projection older than the one it holds", () => {
    const now = () => fake.hooks.render(useRoom, auth).live;
    expect(now()).toBeNull();
    emit(GAME_SOCKET_EVENTS.scenario, { id: "lc2-default" });

    emit(GAME_SOCKET_EVENTS.state, message(3, "v3"));
    expect(now()).toMatchObject({ version: 3, state: { mark: "v3" } });

    // Arrives late, after version 3: dropped.
    emit(GAME_SOCKET_EVENTS.state, message(2, "v2"));
    expect(now()).toMatchObject({ version: 3, state: { mark: "v3" } });

    // Not lower, so kept: the same version again on a reconnect.
    emit(GAME_SOCKET_EVENTS.state, message(3, "v3 again"));
    expect(now()).toMatchObject({ version: 3, state: { mark: "v3 again" } });

    emit(GAME_SOCKET_EVENTS.state, message(5, "v5"));
    emit(GAME_SOCKET_EVENTS.state, message(4, "v4"));
    expect(now()).toMatchObject({ version: 5, state: { mark: "v5" } });
    emit(GAME_SOCKET_EVENTS.state, message(6, "v6"));
    expect(now()).toMatchObject({ version: 6, state: { mark: "v6" } });
  });
});
