// The City Settlers mark: a three-by-three plot of map tiles with the river
// running through it, as the Cumberland crosses the Nashville board.
const TILES = ["ggr", "grg", "rgl"] as const;

const FILL = { g: "var(--primary)", r: "#4f9fc6", l: "#a9cf9b" } as const;

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 3 3" className={className} aria-hidden="true">
      {TILES.flatMap((row, y) =>
        [...row].map((t, x) => (
          <rect
            key={`${x},${y}`}
            x={x + 0.06}
            y={y + 0.06}
            width={0.88}
            height={0.88}
            rx={0.12}
            fill={FILL[t as keyof typeof FILL]}
          />
        )),
      )}
    </svg>
  );
}
