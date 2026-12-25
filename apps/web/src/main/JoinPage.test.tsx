// The join form driven through a successful join, with a stand-in server.

import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinGame } from "./api";
import { JoinPage } from "./JoinPage";
import type { Seat } from "./session";
import { elementsOf, type HookRunner } from "./test-hooks";

const fake = vi.hoisted(() => ({ hooks: null as unknown as HookRunner }));
vi.mock("react", async (importOriginal) => {
  const { hookRunner } = await import("./test-hooks");
  fake.hooks = hookRunner();
  return { ...(await importOriginal<object>()), ...fake.hooks.mocks };
});
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSearchParams: () => [new URLSearchParams("code=abcd")],
  useLocation: () => ({ state: null }),
}));
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  joinGame: vi.fn(),
}));

const seat: Seat = {
  roomCode: "ABCD",
  participantId: "p1",
  username: "Ada",
  token: "secret-token",
  pin: "4821",
};
const stored = new Map<string, string>();

beforeEach(() => {
  stored.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => stored.set(k, v),
    removeItem: (k: string) => stored.delete(k),
  });
  vi.mocked(joinGame).mockResolvedValue(seat);
});
afterEach(() => {
  fake.hooks.unmount();
  vi.unstubAllGlobals();
});

describe("Join (REQ-012)", () => {
  it("REQ-012: on success stores the token, shows the PIN, then leads to the city view", async () => {
    const page = () => fake.hooks.render(JoinPage);
    const name = elementsOf(page()).find((e) => e.props.maxLength === 24)!;
    name.props.onChange({ target: { value: "Ada" } });
    const form = elementsOf(page()).find((e) => e.type === "form")!;
    form.props.onSubmit({ preventDefault() {} });
    await vi.waitFor(() => expect(stored.size).toBe(1));

    expect(joinGame).toHaveBeenCalledWith("ABCD", { username: "Ada" });
    expect(JSON.parse(stored.get("citysettlers:seat:ABCD")!)).toMatchObject({
      token: "secret-token",
      pin: "4821",
    });

    const html = renderToStaticMarkup(<MemoryRouter>{page()}</MemoryRouter>);
    expect(html).toContain("4821");
    expect(html).not.toContain("<form");
    expect(html).toContain('href="/city/ABCD"');
  });
});
