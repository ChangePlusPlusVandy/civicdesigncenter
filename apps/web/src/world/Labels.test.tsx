import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LabelLayer } from "./Labels";

it("keeps a label in front inside the label layer, under the page's cards", () => {
  const html = renderToStaticMarkup(
    <LabelLayer
      labels={[{ id: "a", position: [0, 0, 0], node: "A", front: true }]}
      elements={{ current: new Map() }}
    />,
  );
  const [layer, label] = html.match(/<div[^>]*>/g) ?? [];
  expect(label).toContain("z-10");
  expect(layer).toContain("isolate");
});
