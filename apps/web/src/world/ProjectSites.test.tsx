import { isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { Scaffold } from "./ProjectSites";

// Every `size` given to a part in the tree, as text.
function sizes(node: ReactNode): string[] {
  if (Array.isArray(node)) return node.flatMap(sizes);
  if (!isValidElement<{ size?: number[]; children?: ReactNode }>(node))
    return [];
  const { size, children } = node.props;
  return [...(size ? [size.join(",")] : []), ...sizes(children)];
}

// Parts cache one geometry per size, so a size that followed the project's
// progress would grow the cache with every payment.
describe("Scaffold", () => {
  it("uses the same part sizes however far the building has risen", () => {
    const low = new Set(sizes(Scaffold({ height: 0.12 })));
    for (const height of [0.2, 0.37, 0.5123, 0.9]) {
      for (const size of sizes(Scaffold({ height }))) {
        expect(low).toContain(size);
      }
    }
  });
});
