import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { errorText, num, signed } from "./look";

const root = new URL("../../../../", import.meta.url);
const source = (path: string) => readFileSync(new URL(path, root), "utf8");

const FALLBACK = errorText("NO_SUCH_CODE");

// Every RuleErrorCode the engine can return (RULE-006).
function engineCodes(): string[] {
  const types = source("packages/engine/src/types.ts");
  const union = /export type RuleErrorCode =([^;]+);/.exec(types)?.[1] ?? "";
  return [...union.matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]!);
}

// Codes the server's pipeline and moderation put in an ack (ARCH-016,
// ARCH-019, ARCH-042): every upper-case literal in them but the names of
// thrown errors, which reach the client as INTERNAL.
function serverCodes(): string[] {
  return [
    "apps/server/src/game/pipeline.ts",
    "apps/server/src/game/moderation.ts",
  ].flatMap((file) =>
    [...source(file).matchAll(/(?<!Error\()"([A-Z][A-Z_]{2,})"/g)].map(
      (m) => m[1]!,
    ),
  );
}

// The codes useRoom makes up when no ack arrives.
function clientCodes(): string[] {
  const room = source("apps/web/src/main/useRoom.ts");
  return [...room.matchAll(/code: "([A-Z_]+)"/g)].map((m) => m[1]!);
}

const ackCodes = () => [...serverCodes(), ...clientCodes()];

describe("errorText (RULE-006, ARCH-016)", () => {
  it("finds the codes it checks", () => {
    expect(engineCodes()).toContain("NOT_YOUR_BUILDING");
    expect(ackCodes()).toEqual(
      expect.arrayContaining(["INTERNAL", "UNKNOWN_PLAYER", "TIMEOUT"]),
    );
  });

  it.each([...new Set([...engineCodes(), ...ackCodes()])])(
    "has plain words for %s",
    (code) => {
      expect(errorText(code)).not.toBe(FALLBACK);
    },
  );
});

// REQ-101: numbers up to the largest a teacher can set (RULE-132) and the
// totals built from them read with a thousands separator.
describe("number formatting", () => {
  it("groups thousands", () => {
    expect(num(0)).toBe("0");
    expect(num(999)).toBe("999");
    expect(num(9999)).toBe("9,999");
    expect(num(12450)).toBe("12,450");
  });

  it("signs a change and groups it", () => {
    expect(signed(4995)).toBe("+4,995");
    expect(signed(-4999)).toBe("−4,999");
    expect(signed(0)).toBe("0");
  });
});
