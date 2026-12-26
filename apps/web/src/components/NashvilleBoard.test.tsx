import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import nashville from "../../../../scenarios/nashville-v1.json";
import { BOARD_ROWS, NEIGHBORHOODS } from "./nashville";
import { NashvilleBoard } from "./NashvilleBoard";

// The drawing is a copy of the scenario's map, so the home page does not ship
// the whole scenario. It must stay the same place.
describe("NashvilleBoard", () => {
  it("draws the Nashville scenario's tiles", () => {
    expect([...BOARD_ROWS]).toEqual(nashville.map.tiles);
  });

  it("names, colours and places the scenario's five neighborhoods", () => {
    expect(NEIGHBORHOODS).toEqual(
      nashville.cities.map(({ id, name, color, plot }) => ({
        id,
        name,
        color,
        plot,
      })),
    );
  });

  it("is an image with a name when labelled, decoration otherwise", () => {
    const named = renderToStaticMarkup(<NashvilleBoard label="The map" />);
    expect(named).toContain('role="img"');
    expect(named).toContain('aria-label="The map"');
    expect(renderToStaticMarkup(<NashvilleBoard />)).toContain(
      'aria-hidden="true"',
    );
  });

  it("draws only the rows of a band", () => {
    const band = renderToStaticMarkup(<NashvilleBoard rows={[4, 9]} />);
    expect(band).toContain('viewBox="0 4 16 5"');
    expect(band.match(/<rect /g)).toHaveLength(1 + 16 * 5);
  });
});
