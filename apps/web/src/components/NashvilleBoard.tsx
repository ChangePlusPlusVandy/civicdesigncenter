import { useId } from "react";
import { BOARD_ROWS, NEIGHBORHOODS } from "./nashville";

// The Nashville board drawn flat for the pages outside a game: the home page
// and 404. In a game the map comes from the server (MapView).

// The in-game map's colours (look.ts kindLook, MapView), so this reads as the
// same place. Open ground is a step darker than the page so the tiles show.
const FILL: Record<string, string> = {
  ".": "#dbe7d2",
  W: "#a9cf9b",
  w: "#a9cf9b",
  "~": "#7fbfdc",
  c: "#dcae8c",
  u: "#eab676",
  D: "#c9c5b6",
};

const GAP = 0.08;

export function NashvilleBoard({
  rows = [0, 16],
  highlight = null,
  slice = false,
  className,
  label,
}: {
  // The rows to show, [first, last), for a band cut from the board.
  rows?: readonly [number, number];
  // A neighborhood id to fill in its own colour; the others stay pale.
  highlight?: string | null;
  // Fill the box and crop the board, instead of fitting all of it in.
  slice?: boolean;
  className?: string;
  // Read out instead of the picture; without it the drawing is decoration.
  label?: string;
}) {
  const clip = useId();
  const [top, bottom] = rows;
  const plotOf = (x: number, y: number) =>
    NEIGHBORHOODS.find(
      ({ plot: p }) =>
        x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height,
    );
  return (
    <svg
      viewBox={`0 ${top} 16 ${bottom - top}`}
      preserveAspectRatio={slice ? "xMidYMid slice" : "xMidYMid meet"}
      className={className}
      {...(label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true })}
    >
      <clipPath id={clip}>
        <rect x={0} y={top} width={16} height={bottom - top} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {BOARD_ROWS.slice(top, bottom).flatMap((row, i) =>
          [...row].map((kind, x) => {
            const y = top + i;
            const city = kind === "." ? plotOf(x, y) : undefined;
            const lit = city && (highlight === null || highlight === city.id);
            return (
              <rect
                key={`${x},${y}`}
                x={x + GAP / 2}
                y={y + GAP / 2}
                width={1 - GAP}
                height={1 - GAP}
                rx={0.06}
                fill={city ? city.color : FILL[kind]}
                fillOpacity={city ? (lit ? 0.9 : 0.3) : 1}
                className="transition-[fill-opacity] duration-200 motion-reduce:transition-none"
              />
            );
          }),
        )}
      </g>
    </svg>
  );
}
