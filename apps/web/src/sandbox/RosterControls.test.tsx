// The teacher's roster controls (REQ-109).

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Ack, AdminMessage, RosterEntry } from "@cs/idle";
import { renamePlayer } from "./game/roster";
import { LockRoom, PlayerControls } from "./RosterControls";

vi.mock("@/components/ui/button", () => import("../components/ui/button"));

const ana: RosterEntry = {
  playerId: "p1",
  name: "Ana",
  cityId: "green",
  contribution: {
    builds: 0,
    upgrades: 0,
    trades: 0,
    market: 0,
    votes: 0,
    reflections: 0,
  },
};
const run = async () => true;

describe("LockRoom", () => {
  it("offers to lock an open game", () => {
    const html = renderToStaticMarkup(
      <LockRoom locked={false} ended={false} run={run} />,
    );
    expect(html).toContain("Lock game");
    expect(html).not.toContain("nobody new can join");
  });

  it("says a locked game takes nobody new, and offers to unlock it", () => {
    const html = renderToStaticMarkup(
      <LockRoom locked ended={false} run={run} />,
    );
    expect(html).toContain("Unlock game");
    expect(html).toContain("Locked: nobody new can join.");
  });

  it("is hidden once the game has ended", () => {
    expect(renderToStaticMarkup(<LockRoom locked ended run={run} />)).toBe("");
  });
});

describe("PlayerControls", () => {
  it("has labelled move, rename and remove controls", () => {
    const html = renderToStaticMarkup(
      <PlayerControls
        player={ana}
        cities={[
          { id: "green", name: "Green City" },
          { id: "blue", name: "Blue City" },
        ]}
        admin={async () => ({ ok: true, version: 1 })}
        onError={() => {}}
      />,
    );
    expect(html).toContain('aria-label="Move Ana"');
    expect(html).toContain('aria-label="Rename Ana"');
    expect(html).toContain('aria-label="Remove Ana"');
  });
});

describe("renamePlayer", () => {
  const setup = () => {
    const sent: AdminMessage[] = [];
    const admin = async (message: AdminMessage): Promise<Ack> => {
      sent.push(message);
      return { ok: true, version: 2 };
    };
    return { sent, admin };
  };

  it("sends the new name, trimmed", async () => {
    const { sent, admin } = setup();
    const ask = vi.fn(() => "  Bo ");
    expect(await renamePlayer(admin, ana, ask)).toEqual({
      ok: true,
      version: 2,
    });
    expect(ask).toHaveBeenCalledWith("New name for Ana", "Ana");
    expect(sent).toEqual([
      { type: "renamePlayer", playerId: "p1", name: "Bo" },
    ]);
  });

  it("sends nothing when cancelled, blank or unchanged", async () => {
    const { sent, admin } = setup();
    for (const answer of [null, "   ", "Ana"]) {
      expect(await renamePlayer(admin, ana, () => answer)).toBeNull();
    }
    expect(sent).toEqual([]);
  });
});
