// The teacher's roster controls (REQ-109).

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Ack, AdminMessage, RosterEntry } from "@cs/idle";
import { saveName } from "./game/roster";
import {
  LockRoom,
  PlayerControls,
  RenameDialog,
  RenameForm,
} from "./RosterControls";

vi.mock("@/components/ui/button", () => import("../components/ui/button"));
vi.mock("@/components/ui/input", () => import("../components/ui/input"));
vi.mock("@/main/ui", () => import("../main/ui"));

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
    policies: 0,
    civic: 0,
  },
};
const run = async () => true;
const accept = async (): Promise<Ack> => ({ ok: true, version: 2 });

// The rendered form with these fields; handlers do nothing.
function form(name: string, error = "", saving = false) {
  return renderToStaticMarkup(
    <RenameForm
      name={name}
      current="Ana"
      error={error}
      saving={saving}
      onChange={() => {}}
      onSubmit={() => {}}
      onCancel={() => {}}
    />,
  );
}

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
  it("has labelled move, rename and remove controls, and no dialog yet", () => {
    const html = renderToStaticMarkup(
      <PlayerControls
        player={ana}
        cities={[
          { id: "green", name: "Green City" },
          { id: "blue", name: "Blue City" },
        ]}
        admin={accept}
        onError={() => {}}
      />,
    );
    expect(html).toContain('aria-label="Move Ana"');
    expect(html).toContain('aria-label="Rename Ana"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-label="Remove Ana"');
    expect(html).not.toContain("<dialog");
  });
});

describe("RenameDialog", () => {
  it("is a named dialog with a labelled field holding the current name", () => {
    const html = renderToStaticMarkup(
      <RenameDialog player={ana} admin={accept} onClose={() => {}} />,
    );
    expect(html).toMatch(/<dialog[^>]*aria-label="Rename Ana"/);
    expect(html).toContain('<label for="rename-name"');
    expect(html).toMatch(/<input[^>]*id="rename-name"[^>]*value="Ana"/);
    expect(html).toContain(">Save</button>");
    expect(html).toContain(">Cancel</button>");
  });
});

describe("RenameForm", () => {
  it("has Save and Cancel buttons big enough to tap (44 px)", () => {
    const buttons = form("Bo").match(/<button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button).toContain("h-11");
      expect(button).toContain("min-w-11");
    }
  });

  it("shows the server's reason under the field and ties it to the field", () => {
    const html = form("Bo", "Someone already has that name. Try another.");
    expect(html).toMatch(
      /<p id="rename-error" role="alert"[^>]*>Someone already has that name\. Try another\.<\/p>/,
    );
    expect(html).toMatch(/<input[^>]*aria-invalid="true"/);
    expect(html).toMatch(/<input[^>]*aria-describedby="rename-error"/);
    expect(form("Bo")).not.toContain("rename-error");
  });

  it("can't be saved while saving, blank, too short or unchanged", () => {
    const saveDisabled = (html: string) =>
      (html.match(/<button[^>]*>/g) ?? [])
        .find((tag) => tag.includes('type="submit"'))
        ?.includes('disabled=""');
    expect(saveDisabled(form("Bo"))).toBe(false);
    expect(saveDisabled(form("Bo", "", true))).toBe(true);
    expect(saveDisabled(form("  "))).toBe(true);
    expect(saveDisabled(form("B"))).toBe(true);
    expect(saveDisabled(form(" Ana "))).toBe(true);
  });
});

describe("saveName", () => {
  const recorder = (reply: Ack) => {
    const sent: AdminMessage[] = [];
    const admin = async (message: AdminMessage): Promise<Ack> => {
      sent.push(message);
      return reply;
    };
    return { sent, admin };
  };

  it("sends the new name, trimmed, and is done when the server accepts", async () => {
    const { sent, admin } = recorder({ ok: true, version: 2 });
    expect(await saveName(admin, ana, "  Bo ")).toEqual({ done: true });
    expect(sent).toEqual([
      { type: "renamePlayer", playerId: "p1", name: "Bo" },
    ]);
  });

  it("returns the server's BAD_NAME or NAME_TAKEN message to show", async () => {
    for (const [code, message] of [
      ["BAD_NAME", "Please pick another name."],
      ["NAME_TAKEN", "Someone already has that name. Try another."],
    ] as const) {
      const { admin } = recorder({ ok: false, code, message });
      expect(await saveName(admin, ana, "Bo")).toEqual({
        done: false,
        error: message,
      });
    }
  });

  it("sends nothing when the name is unchanged", async () => {
    const { sent, admin } = recorder({ ok: true, version: 2 });
    expect(await saveName(admin, ana, " Ana ")).toEqual({ done: true });
    expect(sent).toEqual([]);
  });
});
