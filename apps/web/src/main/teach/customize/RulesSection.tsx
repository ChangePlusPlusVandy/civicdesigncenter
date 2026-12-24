import type { ReactNode } from "react";
import { Num, Sentence } from "./fields";

// RULE-080 – RULE-085 in words.
export function RulesSection() {
  return (
    <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
      <Group title="Food">
        <Sentence>
          Each round, one food feeds <Num k="stats.peoplePerFood" /> people.
        </Sentence>
      </Group>
      <Group
        title="Happiness"
        note="The score is food per person plus wealth, divided by pollution times people. Clean, rich and well-fed cities score high."
      >
        <Sentence>
          Happiness rises when the score is above{" "}
          <Num k="stats.happiness.riseAbove" />
        </Sentence>
        <Sentence>
          and falls when it is below <Num k="stats.happiness.fallBelow" />
        </Sentence>
      </Group>
      <Group title="People" note="The score is happiness divided by people.">
        <Sentence>
          Someone moves in when the score is above{" "}
          <Num k="stats.population.riseAbove" />
        </Sentence>
        <Sentence>
          and leaves when it is below <Num k="stats.population.fallBelow" />
        </Sentence>
      </Group>
      <Group title="Pollution in cities">
        <Sentence>
          In a round when no building changes it,{" "}
          <Num k="stats.pollutionDecay" /> pollution clears.
        </Sentence>
        <Sentence>
          A city with more than <Num k="stats.crowding.above" /> people is
          crowded: it gets 1 more pollution for every{" "}
          <Num k="stats.crowding.divisor" /> people over{" "}
          <Num k="stats.crowding.from" />.
        </Sentence>
      </Group>
      <Group title="Pollution in the water">
        <Sentence>
          Water gets 1 more pollution for every{" "}
          <Num k="stats.spread.toFeatureDivisor" /> in nearby cities.
        </Sentence>
        <Sentence>
          With more than <Num k="stats.spread.toCityAbove" /> in the water, each
          nearby city gets 1 more for every{" "}
          <Num k="stats.spread.toCityDivisor" />.
        </Sentence>
      </Group>
    </div>
  );
}

function Group({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {note ? (
        <p className="text-sm leading-5 text-muted-foreground">{note}</p>
      ) : null}
      {children}
    </section>
  );
}
