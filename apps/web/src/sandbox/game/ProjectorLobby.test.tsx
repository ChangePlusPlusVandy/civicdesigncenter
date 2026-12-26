// The projector's lobby: the join card the class reads before the teacher
// starts, and the pop on a count that goes up.

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pop } from "@/components/Pop";
import { countRose } from "@/lib/countRose";
import { LobbyTag } from "@/world/Labels";
import { LobbyCard } from "./ProjectorLobby";

beforeEach(() => {
  // usePrefersReducedMotion reads the media query as it first renders.
  vi.stubGlobal("window", {
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
});
afterEach(() => vi.unstubAllGlobals());

function card(open: boolean, total = 3) {
  return renderToStaticMarkup(
    <LobbyCard
      open={open}
      code="ABCDE"
      joinAddress="example.org/sandbox/join"
      intro="Every city shares the river."
      total={total}
    />,
  );
}

describe("LobbyCard", () => {
  it("says what to do, with the code in large type", () => {
    const html = card(true);
    expect(html).toContain("Go to example.org/sandbox/join and type the code");
    expect(html).toMatch(/data-testid="projector-code"[^>]*>ABCDE</);
    expect(html).toMatch(/text-6xl[^"]*2xl:text-8xl[^"]*"[^>]*>ABCDE/);
    expect(html).toContain("Every city shares the river.");
  });

  it("counts the room, politely announced", () => {
    expect(card(true, 3)).toMatch(/<output[^>]*>.*3 students have joined/);
    expect(card(true, 0)).toContain("Waiting for the first student");
  });

  it("is a card to read, with nothing to press", () => {
    const html = card(true);
    expect(html).not.toMatch(/<(button|input|a)\b/);
  });

  it("starts with no pop: opening the page animates nothing", () => {
    expect(card(true)).not.toContain("animate-count-pop");
    expect(card(true)).not.toContain("animate-lobby-out");
  });

  it("shows nothing once the game is going", () => {
    expect(card(false)).toBe("");
  });
});

describe("the count's pop", () => {
  it("pops only when a count goes up while the page watches", () => {
    expect(countRose(null, 4)).toBe(false);
    expect(countRose(2, 3)).toBe(true);
    expect(countRose(3, 3)).toBe(false);
    // A student moved away or removed: no celebration.
    expect(countRose(3, 2)).toBe(false);
  });

  it("is scale only, and reduced motion holds it still", async () => {
    const { readFile } = await import("node:fs/promises");
    const css = await readFile(
      new URL("../../index.css", import.meta.url),
      "utf8",
    );
    const keyframes = /@keyframes count-pop \{([^@]*?)\n\}/.exec(css)?.[1];
    expect(keyframes).toContain("transform: scale(");
    expect(keyframes).not.toContain("opacity");
    const reduced = /prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(
      css,
    )?.[1];
    expect(reduced).toContain(".animate-count-pop");
    expect(reduced).toContain(".animate-lobby-out");
  });

  it("renders its children without a pop on first render", () => {
    const html = renderToStaticMarkup(<Pop value={2}>2 joined</Pop>);
    expect(html).toBe('<span class="inline-block">2 joined</span>');
  });
});

describe("LobbyTag", () => {
  it("names the city with its count, and no student names", () => {
    const html = renderToStaticMarkup(
      <LobbyTag text="Germantown" color="#d9574a" note="3 joined" value={3} />,
    );
    expect(html).toContain("Germantown");
    expect(html).toContain("3 joined");
    expect(html).toContain("@min-[72rem]:text-xl");
  });
});
