# Scenarios

A scenario is the data for one version of the game: its map, cities, buildings
and starting resources. The rules stay the same, so a new city needs no new
code.

- **`nashville-v1.json`** is the main scenario: five Nashville neighborhoods
  around the Cumberland River.
- **`lc2-default.json`** is the original City Settlers game, LC2. We use it to
  check that our rules match.

Nashville uses the numbers from LC2. Only the map, nature and cities differ.
It is uneven on purpose: Germantown and The Gulch have no woods, so they
depend on gifts for lumber.

## Make your own

The easiest way is the new-game form at `/teach`. Change what you want, then
download the scenario to use it again.

To edit a file by hand, see the [file format](../docs/agents/SCENARIOS.md).
