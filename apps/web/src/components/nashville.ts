// The Nashville scenario's board (scenarios/nashville-v1.json), copied so the
// home page's first load stays under REQ-102. NashvilleBoard.test.tsx fails if
// the scenario changes and this does not.

export const BOARD_ROWS = [
  "WWW.........~~ww",
  "WWW.........~~ww",
  "WWW........~~.ww",
  "W.........~~..ww",
  "W.........~~...w",
  "W........~~....w",
  "W........~~....w",
  "W....DDD~~.....w",
  "W....DDD~~.....w",
  "W....DDD~~......",
  "Wcc.....~~......",
  "Wcc.....~~......",
  ".........~~.....",
  "........uu~~....",
  "........uu.~~...",
  "............~~..",
] as const;

export type Neighborhood = {
  id: string;
  name: string;
  color: string;
  plot: { x: number; y: number; width: number; height: number };
};

export const NEIGHBORHOODS: readonly Neighborhood[] = [
  {
    id: "red",
    name: "Germantown",
    color: "#d9574a",
    plot: { x: 5, y: 2, width: 4, height: 4 },
  },
  {
    id: "green",
    name: "East Nashville",
    color: "#3f9a5a",
    plot: { x: 11, y: 5, width: 4, height: 4 },
  },
  {
    id: "pink",
    name: "The Gulch",
    color: "#dc6aa9",
    plot: { x: 4, y: 11, width: 4, height: 4 },
  },
  {
    id: "blue",
    name: "Sylvan Park",
    color: "#4b76d1",
    plot: { x: 1, y: 5, width: 4, height: 4 },
  },
  {
    id: "yellow",
    name: "12 South",
    color: "#e2ad2c",
    plot: { x: 0, y: 12, width: 4, height: 4 },
  },
];
