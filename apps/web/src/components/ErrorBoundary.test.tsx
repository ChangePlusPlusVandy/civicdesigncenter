import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

// The root Vitest config has no "@" alias.
vi.mock("@/lib/utils", () => import("../lib/utils"));
vi.mock("@/components/ui/button", () => import("./ui/button"));

// Server rendering skips error boundaries, so drive the two states directly.
function renderWith(failed: boolean) {
  const boundary = new ErrorBoundary({ children: <p>the game</p> });
  boundary.state = { failed };
  return renderToStaticMarkup(<>{boundary.render()}</>);
}

describe("ErrorBoundary (REQ-105)", () => {
  it("shows its children until something throws", () => {
    expect(renderWith(false)).toBe("<p>the game</p>");
  });

  it("replaces a crashed screen with a way back instead of a blank page", () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true });
    const html = renderWith(true);
    expect(html).toContain('role="alert"');
    expect(html).toContain("<h1");
    expect(html).toContain("Something went wrong");
    expect(html).toMatch(/<button[^>]*>Reload<\/button>/);
    expect(html).not.toContain("the game");
  });

  it("clears the error when the route changes, so Back and links work", () => {
    const crashed = { failed: true, resetKey: "/city/ABCD" };
    const props = (resetKey: string) => ({ children: null, resetKey });
    // A re-render on the same page keeps the error screen.
    expect(
      ErrorBoundary.getDerivedStateFromProps(props("/city/ABCD"), crashed),
    ).toBeNull();
    // Another page renders its own screen again.
    expect(ErrorBoundary.getDerivedStateFromProps(props("/"), crashed)).toEqual(
      {
        failed: false,
        resetKey: "/",
      },
    );
  });
});
