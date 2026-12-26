import { useEffect, useRef } from "react";
import type { PolicyId } from "@cs/idle";
import { TitleCard, type TitleCardText } from "@/components/TitleCard";
import { useTimed } from "@/lib/useTimed";
import { SEASON_CARD_MS, ballotLine, meetingOpened } from "./seasonCue";
import { play } from "@/lib/sound";

// On the projector, a title card when the teacher opens a Town Meeting: the
// moment the class stops building and talks. It goes early if the meeting
// closes, to make room for the season card.
export function MeetingCard({
  ballot,
}: {
  ballot: readonly PolicyId[] | null;
}) {
  const wasOpen = useRef<boolean | null>(null);
  const [card, show] = useTimed<TitleCardText>(SEASON_CARD_MS);

  useEffect(() => {
    const before = wasOpen.current;
    wasOpen.current = ballot !== null;
    if (!ballot) show(null);
    else if (meetingOpened(before, true)) {
      show({
        eyebrow: "🏛️ Town Meeting",
        title: "Time to vote",
        line: ballotLine(ballot),
      });
      play("meeting");
    }
  }, [ballot, show]);

  return <TitleCard text={card} />;
}
