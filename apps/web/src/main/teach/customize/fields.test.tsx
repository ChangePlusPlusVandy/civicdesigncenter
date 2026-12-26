// A changed number says what it was as text under the box, which shows on a
// touch screen, rather than only as a hover title (REQ-101).

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../../scenarios/lc2-default.json";
import { startDraft } from "./draft";
import { EditorContext } from "./editor";
import { NumField } from "./fields";

const base = ScenarioSchema.parse(lc2);

const render = (minBid: number, problem?: string) =>
  renderToStaticMarkup(
    <EditorContext.Provider
      value={{
        draft: startDraft(base),
        scenario: { ...base, auction: { ...base.auction, minBid } },
        set: () => {},
        update: () => {},
        problems: new Map(problem ? [["auction.minBid", problem]] : []),
      }}
    >
      <NumField k="auction.minBid">Lowest bid allowed</NumField>
    </EditorContext.Provider>,
  );

describe("Num", () => {
  const was = `was ${base.auction.minBid}`;

  it("shows the starting value under a changed number, tied to the box", () => {
    const html = render(base.auction.minBid + 2);
    expect(html).not.toContain("title=");
    expect(html).toContain(was);
    expect(html).toContain('aria-describedby="field-auction-minBid-was"');
    expect(html).toContain('id="field-auction-minBid-was"');
  });

  it("describes the box by both its problem and its starting value", () => {
    const html = render(-1, "Too low");
    expect(html).toContain(
      'aria-describedby="field-auction-minBid-error field-auction-minBid-was"',
    );
  });

  it("says nothing extra while the number is unchanged", () => {
    const html = render(base.auction.minBid);
    expect(html).not.toContain(was);
    expect(html).not.toContain("aria-describedby");
  });
});
