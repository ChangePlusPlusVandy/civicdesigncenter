import { PROJECTS, type Projection } from "@cs/idle";
import { ProjectProgress } from "./ProjectProgress";

// The teacher's view of every civic project: each shared one with who paid,
// and a row per city for the town projects.
export function ProjectsOverview({ game }: { game: Projection }) {
  const shared = game.projects.filter((p) => p.owner === null);
  const town = game.projects.filter((p) => p.owner !== null);
  const townIds = [...new Set(town.map((p) => p.id))];
  const name = (id: string) => game.cities.find((c) => c.id === id)?.name ?? id;
  return (
    <div className="space-y-4 text-sm">
      <ul className="space-y-3">
        {shared.map((project) => {
          const def = PROJECTS[project.id];
          const percent = Math.round(project.progress * 100);
          return (
            <li key={project.id}>
              <div className="flex justify-between font-semibold">
                <span>
                  <span aria-hidden="true" className="mr-1">
                    {def.icon}
                  </span>
                  {def.name}
                </span>
                <span className="tabular-nums">
                  {project.done
                    ? `Built day ${project.completedTick}`
                    : `${percent}%`}
                </span>
              </div>
              <ProjectProgress value={percent} label={`${def.name} paid`} />
              <p className="mt-1 text-xs text-muted-foreground">
                {project.shares.length
                  ? project.shares
                      .map(
                        (s) =>
                          `${name(s.cityId)} ${Math.round(s.share * 100)}%`,
                      )
                      .join(" · ")
                  : "Nobody has paid in yet."}
              </p>
            </li>
          );
        })}
      </ul>
      <table className="w-full text-left">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-1 font-medium">City</th>
            {townIds.map((id) => (
              <th key={id} className="py-1 pl-3 text-right font-medium">
                {PROJECTS[id].name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {game.cities.map((city) => (
            <tr key={city.id}>
              <td className="py-1.5 font-semibold">{city.name}</td>
              {townIds.map((id) => {
                const project = town.find(
                  (p) => p.id === id && p.owner === city.id,
                );
                return (
                  <td key={id} className="py-1.5 pl-3 text-right tabular-nums">
                    {project?.done
                      ? "Built"
                      : `${Math.round((project?.progress ?? 0) * 100)}%`}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
