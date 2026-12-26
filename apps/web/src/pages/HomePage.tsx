import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { NEIGHBORHOODS } from "@/components/nashville";
import { NashvilleBoard } from "@/components/NashvilleBoard";
import { cn } from "@/lib/utils";

// REQ-001. Every section hangs from the frame's centre line: text to its
// left, the board and the round to its right. Below `lg` the parts stack.
const AXIS = "lg:grid lg:grid-cols-2 lg:gap-x-12";
const FRAME = "mx-auto w-full max-w-6xl px-5 sm:px-8";

// The round as the student sees it (GAME-RULES §3, §7–§9).
const ROUND = [
  {
    name: "Auction",
    text: "Teams bid in secret on farms, mines and camps. The highest bid a team can pay wins the building.",
  },
  {
    name: "Build",
    text: "Teams place what they won on their neighborhood and choose which buildings to run. Each one needs workers.",
  },
  {
    name: "Results",
    text: "Buildings produce and use up what is nearby. People, pollution and happiness change, and the river and woods regrow, slower when pollution is high.",
  },
];

export function HomePage() {
  return (
    <div className="w-full">
      <section
        className={cn(FRAME, AXIS, "items-center py-10 sm:py-14 lg:py-12")}
      >
        <div>
          <h1 className="text-[2.5rem] leading-[1.02] font-semibold tracking-[-0.035em] sm:text-6xl lg:text-[3.75rem]">
            Five neighborhoods, one&nbsp;river
          </h1>
          <p className="mt-6 max-w-[36ch] text-lg leading-7">
            City Settlers is a classroom city-planning game made with
            Nashville’s Civic Design Center. Each team runs a neighborhood, and
            every team draws on the same river and woods.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button asChild size="lg">
              <Link to="/join">Join a game</Link>
            </Button>
            <Link
              to="/teach"
              className="inline-flex items-center rounded-md text-base font-semibold text-primary underline pointer-coarse:min-h-11 underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Host a game as a teacher
            </Link>
          </div>
        </div>
        <TheMap />
      </section>

      <section
        aria-labelledby="round"
        className="bg-primary text-primary-foreground"
      >
        <div className={cn(FRAME, AXIS, "py-20 lg:py-28")}>
          <div>
            <h2
              id="round"
              className="text-4xl font-semibold tracking-[-0.03em] sm:text-5xl"
            >
              How a round goes
            </h2>
            <p className="mt-5 max-w-[34ch] text-lg leading-7 text-primary-foreground/90">
              The teacher moves the class from one part of the round to the
              next; nothing runs on a timer. Teams can give each other resources
              at any time.
            </p>
          </div>
          <ol className="mt-12 grid gap-10 lg:mt-1">
            {ROUND.map((step) => (
              <li key={step.name} className="max-w-[46ch]">
                <h3 className="text-2xl font-semibold tracking-tight">
                  {step.name}
                </h3>
                <p className="mt-2 text-lg leading-7 text-primary-foreground/90">
                  {step.text}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}

// The one thing to try on the page: point at a neighborhood to see its plot
// on the board; press it to keep it lit.
function TheMap() {
  const [pressed, setPressed] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const lit = pointed ?? pressed;
  const name = NEIGHBORHOODS.find((n) => n.id === lit)?.name;
  return (
    <figure className="mt-12 lg:mt-0">
      <NashvilleBoard
        highlight={lit}
        className="mx-auto block aspect-square w-full max-w-[30rem] lg:max-w-[min(30rem,calc(100dvh-18rem))]"
        label={`The Nashville board, 16 by 16 tiles${name ? `, with ${name} filled in` : ""}.`}
      />
      <figcaption className="mx-auto mt-4 max-w-[30rem]">
        <ul
          className="flex flex-wrap gap-1"
          aria-label="Neighborhoods on the Nashville map"
          onPointerLeave={() => setPointed(null)}
        >
          {NEIGHBORHOODS.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                aria-pressed={pressed === n.id}
                onClick={() => setPressed(pressed === n.id ? null : n.id)}
                onPointerEnter={() => setPointed(n.id)}
                className={cn(
                  "flex h-11 items-center gap-2 rounded-xl px-2.5 text-[0.9375rem] font-semibold outline-none transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring",
                  pressed === n.id && "bg-card",
                )}
              >
                <span
                  aria-hidden="true"
                  className="size-3.5 rounded-sm"
                  style={{ background: n.color }}
                />
                {n.name}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 px-2.5 text-base leading-6 text-muted-foreground">
          The Cumberland runs past Downtown, with Percy Warner Woods to the west
          and Shelby Bottoms to the east. Teachers can also play Classic, the
          original lake map.
        </p>
      </figcaption>
    </figure>
  );
}
