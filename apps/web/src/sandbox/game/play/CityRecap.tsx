import type { PrivateCity, Projection } from "@cs/idle";
import { cityRecap } from "../story";
import { Leaderboards } from "./CityPanels";

// A student's recap when the game ends: how the valley did, how their own
// city did, the choices it made (research, policies, projects, buildings)
// and how those fitted the class's story (story.ts cityRecap). Public facts
// and the student's own city only.
export function CityRecap({
  game,
  city,
}: {
  game: Projection;
  city: PrivateCity;
}) {
  const recap = cityRecap(game, city.id);
  if (!recap) {
    return (
      <p className="mt-1 text-sm text-muted-foreground">
        {city.name} finished with {city.population} people and{" "}
        {Math.round(city.happiness)} happiness.
      </p>
    );
  }
  return (
    <div className="mt-2 space-y-3 text-left text-sm leading-6">
      <p className="font-medium">{recap.valley}</p>
      <p>{recap.city}</p>
      {recap.link ? (
        <p className="rounded-xl bg-secondary px-3 py-2 font-medium">
          {recap.link}
        </p>
      ) : null}
      <div>
        <h3 className="font-semibold">Your city's choices</h3>
        <dl className="mt-1 space-y-1">
          {recap.choices.map((choice) => (
            <div key={choice.label}>
              <dt className="text-xs font-medium text-muted-foreground">
                {choice.label}
              </dt>
              <dd>{choice.text}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="text-muted-foreground">
        Look up at the projector to talk about the story of your valley.
      </p>
      <details>
        <summary className="cursor-pointer font-semibold">Leaderboards</summary>
        <div className="mt-2">
          <Leaderboards game={game} highlight={city.id} level={3} />
        </div>
      </details>
    </div>
  );
}
