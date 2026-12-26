import {
  PROJECT_MIN_PEOPLE,
  PROJECTS,
  type Bundle,
  type PrivateCity,
  type ProjectView,
  type Projection,
} from "@cs/idle";
import { Button } from "@/components/ui/button";
import { bundleIcon, bundleName } from "../format";
import { giftAmount, projectsFor, stillNeeded } from "../projects";
import { ProjectProgress } from "../ProjectProgress";
import { CostChips, Section } from "../ui";
import type { Run } from "./BuildPanel";

// The Civic tab: big projects the class or the city pays into over time.
export function ProjectsPanel({
  game,
  city,
  run,
}: {
  game: Projection;
  city: PrivateCity;
  run: Run;
}) {
  const { shared, mine } = projectsFor(game.projects, city.id);
  const open = city.population >= PROJECT_MIN_PEOPLE;
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {open
          ? "Pay into a project a little at a time. When it's fully paid, it's built for good."
          : `Civic projects open when your city has ${PROJECT_MIN_PEOPLE} people. You have ${city.population}.`}
      </p>
      <Section title="Shared by every city">
        <ul className="space-y-3">
          {shared.map((project) => (
            <ProjectItem
              key={project.id}
              project={project}
              game={game}
              city={city}
              open={open}
              run={run}
            />
          ))}
        </ul>
      </Section>
      <Section title={`${city.name}'s own`}>
        <ul className="space-y-3">
          {mine.map((project) => (
            <ProjectItem
              key={project.id}
              project={project}
              game={game}
              city={city}
              open={open}
              run={run}
            />
          ))}
        </ul>
      </Section>
    </div>
  );
}

function ProjectItem({
  project,
  game,
  city,
  open,
  run,
}: {
  project: ProjectView;
  game: Projection;
  city: PrivateCity;
  open: boolean;
  run: Run;
}) {
  const def = PROJECTS[project.id];
  const needed = stillNeeded(project);
  const percent = Math.round(project.progress * 100);
  return (
    <li className="rounded-xl border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="font-semibold">
          <span aria-hidden="true" className="mr-1">
            {def.icon}
          </span>
          {def.name}
        </h4>
        <span className="text-sm tabular-nums text-muted-foreground">
          {project.done ? "Built" : `${percent}%`}
        </span>
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">{def.effect}</p>
      {project.done ? (
        <p className="mt-2 text-sm font-semibold text-primary">
          Finished on day {project.completedTick}.
        </p>
      ) : (
        <>
          <div className="mt-2">
            <ProjectProgress value={percent} label={`${def.name} paid`} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Still needed:</span>
            <CostChips cost={needed} />
          </div>
          {open ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(Object.entries(needed) as [keyof Bundle, number][]).map(
                ([key, left]) => {
                  const amount = giftAmount(key, left, city);
                  return (
                    <Button
                      key={key}
                      variant="outline"
                      disabled={!amount || game.phase !== "running"}
                      onClick={() =>
                        run(
                          {
                            type: "contribute",
                            payload: {
                              projectId: project.id,
                              give: { [key]: amount },
                            },
                          },
                          `You gave ${amount} ${bundleName(key).toLowerCase()} to the ${def.name}.`,
                        )
                      }
                    >
                      Give <span aria-hidden="true">{bundleIcon(key)}</span>{" "}
                      {amount || ""}
                      <span className="sr-only">{bundleName(key)}</span>
                    </Button>
                  );
                },
              )}
            </div>
          ) : null}
        </>
      )}
      {project.owner === null && project.shares.length ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Paid by{" "}
          {project.shares
            .map(
              ({ cityId, share }) =>
                `${game.cities.find((c) => c.id === cityId)?.name ?? cityId} ${Math.round(share * 100)}%`,
            )
            .join(", ")}
        </p>
      ) : null}
    </li>
  );
}
