import { useEffect, useRef, useState } from "react";
import { Pop } from "@/components/Pop";
import { TitleCard } from "@/components/TitleCard";
import { cn } from "@/lib/utils";
import { usePrefersReducedMotion } from "@/world/scene";
import { panel } from "./format";
import { kickoffCard, lobbyInstruction, totalText } from "./lobby";

// How long the join card takes to slide away as the game begins
// (index.css animate-lobby-out).
const LEAVE_MS = 700;

// The projector's join card, over the bottom of the map while the class
// waits for the teacher to start: what to do, the code in large type, what's
// at stake, and how many have joined. Counts only, never names (REQ-108).
// When the game begins it slides down off the map instead of vanishing;
// with reduced motion it goes at once. `onHeight` hears how much of the
// map it covers, so the camera can frame the map above it.
export function LobbyCard({
  open,
  code,
  joinAddress,
  intro,
  total,
  onHeight,
}: {
  open: boolean;
  code: string;
  joinAddress: string;
  intro: string;
  total: number;
  onHeight?: (px: number) => void;
}) {
  const reduced = usePrefersReducedMotion();
  const [wasOpen, setWasOpen] = useState(open);
  const [leaving, setLeaving] = useState(false);
  const ref = useRef<HTMLElement>(null);
  // Worked out while rendering, so the card never blinks out for a frame
  // between closing and sliding away.
  if (open !== wasOpen) {
    setWasOpen(open);
    setLeaving(!open && !reduced);
  }

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(false), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  const shown = open || leaving;
  useEffect(() => {
    const card = ref.current;
    if (!shown || !card || !onHeight || typeof ResizeObserver === "undefined")
      return;
    const parent = card.offsetParent as HTMLElement | null;
    // From the card's top edge to the bottom of the map.
    const measure = () =>
      onHeight(
        Math.round(
          (parent?.clientHeight ?? card.offsetTop + card.offsetHeight) -
            card.offsetTop,
        ),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    if (parent) observer.observe(parent);
    return () => observer.disconnect();
  }, [shown, onHeight]);

  if (!shown) return null;
  return (
    <section
      ref={ref}
      aria-label="How to join"
      data-testid="projector-lobby"
      className={cn(
        panel,
        "absolute inset-x-4 bottom-4 mx-auto flex max-w-[76rem] items-center gap-5 px-5 py-4 2xl:gap-8 2xl:p-6",
        leaving && "animate-lobby-out",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="text-2xl font-semibold tracking-tight 2xl:text-4xl">
          {lobbyInstruction(joinAddress)}
        </p>
        <p className="mt-1.5 text-base text-muted-foreground 2xl:mt-2 2xl:text-xl">
          {intro}
        </p>
        {/* A live region (role status), so the count is heard politely. */}
        <output className="mt-1.5 block text-lg font-semibold 2xl:mt-2 2xl:text-2xl">
          <Pop value={total}>{totalText(total)}</Pop>
        </output>
      </div>
      <div className="shrink-0 rounded-2xl bg-primary px-5 py-2.5 text-center text-primary-foreground 2xl:px-6 2xl:py-3">
        <p className="text-base font-medium 2xl:text-lg">Code</p>
        <p
          className="font-mono text-6xl font-semibold tracking-[0.12em] 2xl:text-8xl"
          data-testid="projector-code"
        >
          {code}
        </p>
      </div>
    </section>
  );
}

// The title card for the kickoff (useKickoff.ts).
export function KickoffCard({ on }: { on: boolean }) {
  return <TitleCard text={on ? kickoffCard() : null} />;
}
