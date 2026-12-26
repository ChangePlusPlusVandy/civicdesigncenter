import { lazy, Suspense, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { readBackdropMode, type BackdropMode } from "./backdropMode";
import { usePrefersReducedMotion } from "./scene";
import picture from "./backdrop.webp";

// three.js is large; it loads only on a device that will draw the map live.
const WorldBackdrop = lazy(() =>
  import("./WorldBackdrop").then((module) => ({
    default: module.WorldBackdrop,
  })),
);

// Runs `task` once the browser is idle, so nothing here competes with the
// page's first paint or the student's first taps.
function whenIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(task, { timeout: 2000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(task, 200);
  return () => window.clearTimeout(id);
}

// A decorative picture of the map behind a page (the join page). Every
// device shows a still picture first. Where the map draws fast enough
// (backdropMode.ts) the live 3D map then fades in over it, loaded when the
// browser is idle and nobody is typing. `paused`: a form field is focused or
// a request is on its way, so the live map stops drawing and never delays
// them.
export function Backdrop({
  className,
  paused = false,
}: {
  className?: string;
  paused?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [mode, setMode] = useState<BackdropMode | null>(null);
  const [mounted, setMounted] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [pictureLoaded, setPictureLoaded] = useState(false);

  useEffect(
    () => whenIdle(() => setMode(readBackdropMode(reducedMotion))),
    [reducedMotion],
  );

  // Once mounted the live map stays, paused or not: mounting again would
  // compile its shaders again.
  const live = mode === "live";
  useEffect(() => {
    if (live && !paused && !mounted) return whenIdle(() => setMounted(true));
  }, [live, paused, mounted]);

  return (
    <div
      aria-hidden="true"
      data-backdrop={mode ?? "pending"}
      className={cn("pointer-events-none overflow-hidden", className)}
    >
      <img
        src={picture}
        alt=""
        decoding="async"
        fetchPriority="low"
        onLoad={() => setPictureLoaded(true)}
        className={cn(
          "absolute inset-0 h-full w-full object-cover motion-safe:transition-opacity motion-safe:duration-700",
          pictureLoaded ? "opacity-100" : "opacity-0",
        )}
      />
      {live && mounted ? (
        <div
          className={cn(
            "absolute inset-0 transition-opacity duration-1000",
            drawn ? "opacity-100" : "opacity-0",
          )}
        >
          <Suspense fallback={null}>
            <WorldBackdrop paused={paused} onReady={() => setDrawn(true)} />
          </Suspense>
        </div>
      ) : null}
    </div>
  );
}
