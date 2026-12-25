import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
// Imported through the `@` alias, as the app does, with no mocks: the root
// vitest.config.ts resolves it the same way apps/web/vite.config.ts does.
import { Button } from "@/components/ui/button";

describe("Button", () => {
  it("renders a button with the default variant's classes", () => {
    const html = renderToStaticMarkup(<Button>Join</Button>);
    expect(html).toMatch(
      /^<button class="[^"]*bg-primary[^"]*">Join<\/button>$/,
    );
  });

  it("merges a caller's class over the variant's (cn)", () => {
    const html = renderToStaticMarkup(
      <Button variant="outline" className="bg-red-500">
        Leave
      </Button>,
    );
    expect(html).toContain("bg-red-500");
    expect(html).not.toContain("bg-card");
  });

  it("renders its child instead with asChild", () => {
    const html = renderToStaticMarkup(
      <Button asChild>
        <a href="/play">Play</a>
      </Button>,
    );
    expect(html).toMatch(
      /^<a href="\/play" class="[^"]*bg-primary[^"]*">Play<\/a>$/,
    );
  });
});
