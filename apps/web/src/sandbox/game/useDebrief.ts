import { useEffect, useRef, useState } from "react";
import type { CommonsId, Projection } from "@cs/idle";
import { play } from "@/lib/sound";
import {
  DEBRIEF_SECONDS,
  debriefChapterAt,
  debriefShot,
  type DebriefChapter,
} from "@/world/cinematic";
import { usePrefersReducedMotion } from "@/world/scene";
import { woodsToShow } from "./story";

export interface DebriefState {
  // Showing at all: the game is over and the teacher hasn't hidden it.
  showing: boolean;
  chapter: DebriefChapter;
  // Where the camera should be: the river, a woods, or the whole map.
  shot: CommonsId | null;
  skip: () => void;
  replay: () => void;
}

// Runs the projector's debrief: plays the chapters (cinematic.ts) each time
// the teacher starts it while the page is open (ending the game starts it),
// then holds on the summary. A page opened after it started, or a viewer who
// asked for reduced motion, goes straight to the summary with the camera
// still: the same content, no movement. `fanfare` plays the finale's sting
// with the first play, if the page saw the game before it ended.
export function useDebrief(
  game: Projection | null,
  fanfare: boolean,
): DebriefState {
  const reduced = usePrefersReducedMotion();
  const showing = Boolean(
    game && game.phase === "ended" && game.debrief.showing && game.story,
  );
  const plays = game?.debrief.plays ?? 0;
  // The plays this page has already seen: on a page opened on an ended
  // game, the ones before it opened.
  const seen = useRef<number | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const sung = useRef(false);

  useEffect(() => {
    if (!game) return;
    if (seen.current === null) {
      seen.current = game.phase === "ended" ? plays : 0;
      return;
    }
    if (plays > seen.current) {
      seen.current = plays;
      if (!reduced && showing) setStartedAt(performance.now());
      if (fanfare && !sung.current) {
        sung.current = true;
        play("finale");
      }
    }
  }, [game, plays, reduced, showing, fanfare]);

  useEffect(() => {
    if (startedAt === null) return;
    const timer = window.setInterval(() => {
      const t = performance.now();
      setNow(t);
      if ((t - startedAt) / 1000 >= DEBRIEF_SECONDS) setStartedAt(null);
    }, 200);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const playing = showing && startedAt !== null && !reduced;
  const chapter: DebriefChapter = playing
    ? debriefChapterAt(Math.max(now - startedAt, 0) / 1000).id
    : "summary";
  const woods = game?.story ? woodsToShow(game.story) : "westWoods";
  return {
    showing,
    chapter,
    shot: playing ? debriefShot(chapter, woods) : null,
    skip: () => setStartedAt(null),
    replay: () => {
      if (!reduced) setStartedAt(performance.now());
    },
  };
}
