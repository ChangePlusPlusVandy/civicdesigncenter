// HTML labels pinned to 3D positions: building badges and "+1 🌾" popups.
// They're ordinary React elements in an overlay; one tracker inside the
// canvas moves them to their building's screen position every frame. (drei's
// <Html> mounts a separate React root per label, which never rendered here.)

import { useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Matrix4, Vector3 } from "three";
import {
  BUILDINGS,
  GOOD_INFO,
  type Building,
  type BuildingStatus,
  type Good,
} from "@cs/idle";
import type { StoryHint } from "./storyCues";

export interface Label {
  id: string;
  position: [number, number, number];
  node: ReactNode;
  // Drawn above the other labels: a city's name stays readable when its
  // building badges crowd round it at a close zoom.
  front?: boolean;
}

const STATUS_LABELS: Partial<Record<BuildingStatus, string>> = {
  "no-workers": "Needs workers",
  "commons-empty": "Nothing left to take",
};

export function Badge({ building }: { building: Building }) {
  const def = BUILDINGS[building.kind];
  const problem = building.running ? STATUS_LABELS[building.status] : undefined;
  // The smoke over a kiln or mine comes from here: say so on its badge.
  const smoking =
    (def.pollution ?? 0) > 0 && building.running && building.status === "ok";
  return (
    <div className="flex flex-col items-center gap-0.5 whitespace-nowrap">
      <span className="flex items-center gap-1 rounded-full bg-white/90 px-1.5 py-0.5 text-xs font-semibold text-foreground shadow">
        <span aria-hidden="true">{def.icon}</span>
        {building.kind !== "hall" ? (
          <span className="tracking-tighter text-warn">
            {"★".repeat(building.level)}
          </span>
        ) : null}
        {smoking ? (
          <span className="text-muted-foreground">💨 pollutes</span>
        ) : null}
      </span>
      {problem ? (
        <span className="rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-semibold text-white shadow">
          {problem}
        </span>
      ) : null}
    </div>
  );
}

export function Popup({ building }: { building: Building }) {
  const gains = (
    Object.entries(building.lastOutput) as [Good, number][]
  ).filter(([, amount]) => amount > 0);
  return (
    <span className="animate-float-up block whitespace-nowrap text-sm font-black text-white [text-shadow:0_1px_3px_rgb(0_0_0/60%)]">
      {gains
        .map(
          ([good, amount]) =>
            `+${Math.round(amount * 10) / 10} ${GOOD_INFO[good].icon}`,
        )
        .join(" ")}
    </span>
  );
}

// A name floating over the map: a city, the river or woods, or a landmark.
// A city's tag can carry hints naming the number behind what its town looks
// like ("💨 Smog and soot: high pollution"; cityStory in storyCues.ts).
export function MapTag({
  text,
  color,
  kind = "city",
  hints,
}: {
  text: string;
  color?: string;
  kind?: "city" | "nature" | "landmark";
  hints?: StoryHint[];
}) {
  if (kind === "nature") {
    return (
      <span className="whitespace-nowrap text-xs font-semibold italic text-white [text-shadow:0_1px_2px_rgb(0_0_0/55%)]">
        {text}
      </span>
    );
  }
  const tag = (
    <span
      className={
        kind === "landmark"
          ? "whitespace-nowrap rounded-full bg-foreground/80 px-2 py-0.5 text-xs font-semibold text-background shadow"
          : "flex items-center gap-1 whitespace-nowrap rounded-full bg-white/85 px-2 py-0.5 text-xs font-semibold text-foreground shadow"
      }
    >
      {color ? (
        <span className="size-2 rounded-full" style={{ background: color }} />
      ) : null}
      {text}
    </span>
  );
  if (!hints?.length) return tag;
  // Hints stack above the name, away from the city's own badges.
  return (
    <span className="relative block">
      {tag}
      <span className="absolute bottom-full left-1/2 mb-0.5 flex -translate-x-1/2 flex-col items-center gap-0.5">
        {hints.map((hint) => (
          <span
            key={hint.text}
            className="whitespace-nowrap rounded-full bg-foreground/80 px-1.5 py-0.5 text-[11px] font-semibold text-background shadow"
          >
            <span aria-hidden="true">{hint.icon}</span> {hint.text}
          </span>
        ))}
      </span>
    </span>
  );
}

const projected = new Vector3();

function allPlaced(
  labels: Label[],
  elements: Map<string, HTMLElement>,
  placed: Map<string, HTMLElement>,
): boolean {
  for (const label of labels)
    if (elements.get(label.id) !== placed.get(label.id)) return false;
  return true;
}

// Inside the canvas: moves each label element to its point on screen. Most
// frames only the ambient life moves, so while the camera, the canvas size
// and the labels stay the same it touches no element.
export function LabelTracker({
  labels,
  elements,
}: {
  labels: Label[];
  elements: RefObject<Map<string, HTMLElement>>;
}) {
  const last = useRef({
    view: new Matrix4(),
    projection: new Matrix4(),
    width: 0,
    height: 0,
    labels: null as Label[] | null,
    // The element each label was last placed on: a label whose element
    // mounted (or was replaced) since then still needs placing.
    placed: new Map<string, HTMLElement>(),
  });
  useFrame(({ camera, size }) => {
    const seen = last.current;
    if (
      seen.labels === labels &&
      seen.width === size.width &&
      seen.height === size.height &&
      seen.view.equals(camera.matrixWorldInverse) &&
      seen.projection.equals(camera.projectionMatrix) &&
      allPlaced(labels, elements.current, seen.placed)
    )
      return;
    seen.labels = labels;
    seen.width = size.width;
    seen.height = size.height;
    seen.view.copy(camera.matrixWorldInverse);
    seen.projection.copy(camera.projectionMatrix);
    seen.placed.clear();
    for (const label of labels) {
      const element = elements.current.get(label.id);
      if (!element) continue;
      seen.placed.set(label.id, element);
      projected.set(...label.position).project(camera);
      const x = ((projected.x + 1) / 2) * size.width;
      const y = ((1 - projected.y) / 2) * size.height;
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
  });
  return null;
}

// Outside the canvas: the label elements themselves.
export function LabelLayer({
  labels,
  elements,
}: {
  labels: Label[];
  elements: RefObject<Map<string, HTMLElement>>;
}) {
  return (
    <div
      // Its own stacking layer: a city's name (z-10 among the labels) stays
      // under the controls drawn over the map, like the turn buttons and
      // the Town Crier.
      className="pointer-events-none absolute inset-0 isolate overflow-hidden"
      aria-hidden="true"
    >
      {labels.map((label) => (
        <div
          key={label.id}
          ref={(element) => {
            if (element) elements.current.set(label.id, element);
            else elements.current.delete(label.id);
          }}
          className={`absolute left-0 top-0 will-change-transform${label.front ? " z-10" : ""}`}
          style={{ transform: "translate(-9999px, 0)" }}
        >
          {label.node}
        </div>
      ))}
    </div>
  );
}
