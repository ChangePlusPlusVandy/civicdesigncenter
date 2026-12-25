import { useEffect, useRef } from "react";
import { PROJECTS, type ProjectView, type PublicCity } from "@cs/idle";
import { TitleCard, type TitleCardText } from "@/components/TitleCard";
import { useTimed } from "@/lib/useTimed";
import { newlyFinished, projectTitle } from "./projects";
import { SEASON_CARD_MS } from "./seasonCue";
import { play } from "@/lib/sound";

// A title card when a civic project is finished, like the season card. The
// projector shows shared projects; a student also sees their own city's.
export function ProjectCard({
  projects,
  cities,
  cityId = null,
  sound = false,
}: {
  projects: readonly ProjectView[];
  cities: readonly PublicCity[];
  // The viewer's city, or null on the projector.
  cityId?: string | null;
  sound?: boolean;
}) {
  const previous = useRef<readonly ProjectView[] | null>(null);
  const [card, show] = useTimed<TitleCardText>(SEASON_CARD_MS);

  useEffect(() => {
    const finished = newlyFinished(previous.current, projects).filter(
      (p) => p.owner === null || p.owner === cityId,
    );
    previous.current = projects;
    const project = finished[0];
    if (!project) return;
    const city = cities.find((c) => c.id === project.owner);
    show({
      eyebrow: `${PROJECTS[project.id].icon} Project finished`,
      title: projectTitle(project, city?.name),
      line: PROJECTS[project.id].effect,
    });
    if (sound) play("goal");
  }, [projects, cities, cityId, sound, show]);

  return <TitleCard text={card} />;
}
