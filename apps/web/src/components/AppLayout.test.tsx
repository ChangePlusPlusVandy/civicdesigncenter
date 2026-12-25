import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppLayout } from "./AppLayout";

const hrefs = (base?: string) => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <AppLayout base={base} />
    </MemoryRouter>,
  );
  return [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
};

describe("AppLayout", () => {
  it("links to the main game's pages by default", () => {
    expect(hrefs()).toEqual(["/", "/join", "/teach"]);
  });

  it("keeps the sandbox's links inside /sandbox", () => {
    expect(hrefs("/sandbox")).toEqual([
      "/sandbox",
      "/sandbox/join",
      "/sandbox/teach",
    ]);
  });
});
