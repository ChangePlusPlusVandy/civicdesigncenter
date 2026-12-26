# Scenarios

A scenario holds the data a game is played with: resources, starting stock,
buildings, the map, nature features and cities. `ScenarioSchema` in
`packages/shared/src/scenario.ts` validates it, and the rules that act on it
live in `packages/engine`.

- `lc2-default.json` is the previous City Settlers game ([LC2](https://github.com/Visheshk/LC2)),
  ported so engine work has a real scenario to test against.
- `nashville-v1.json` is the MVP scenario: LC2's rules on a Nashville map.

## For people

Where the two scenarios come from, and why their values are what they are.

### How lc2-default was ported

LC2's code, help text and saved database dump don't always agree. Where they
differ, the port takes the value from the code that ran
(`imports/api/links/methods.js`). Only data is ported; the engine
works out bonuses, pollution and happiness (GAME-RULES §9). GAME-RULES §14
lists the rules that differ from LC2.

| Item                 | Ported value                                                                                                            | Where LC2 disagrees                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Starting stock       | 4 lumber, clay, copper and food; population 3, happiness 5, pollution 0 (`ResetTeamResources`, runs last at game start) | `JoinGame` sets 2 of each and population 5 first              |
| Mine adjacency bonus | +2 resource, −1 pollution, drawing 2 from the deposit                                                                   | Help text and the database dump say +3 resource, +1 pollution |
| Farm                 | upkeep 2 lumber + 1 clay, 4 food, +2 food next to water, adds 2 pollution to the lake                                   | Dump: upkeep 1 lumber + 1 clay, 5 food, +3                    |
| Lumber camp          | upkeep 1 clay, 5 lumber                                                                                                 | Dump: upkeep 1 clay + 1 copper, 8 lumber                      |
| Fishing camp         | upkeep 1 copper                                                                                                         | Dump: 1 lumber + 1 copper                                     |
| Lake tiles           | as in `MakeMap` (includes (6,5) and (7,5))                                                                              | Dump has (5,5) and (6,5)                                      |
| Workers              | 1 per running building                                                                                                  | Implicit in LC2 (`roundEmployed`)                             |
| Cities               | the five with map positions: red, green, pink, blue, yellow                                                             | LC2 lists eight accounts; more than five crashed map setup    |

Some things were left out on purpose. LC2 hard-coded which cities border each
feature; the map's 4-neighbour adjacency gives the same pairs, so the list
isn't needed. Buildings have no purchase price because, as in LC2, a city
pays for one by winning an auction bid in a randomly drawn resource. Two
LC2 bugs stayed behind: tied lots recorded an undefined currency, and the
happiness formula could divide by zero.

### How nashville-v1 was made

Nashville v1 uses LC2's rules, so everything except the map, features
and cities is copied from `lc2-default.json`. The map is the Nashville draft
from the idle sandbox (`packages/idle/src/map.ts`).

| Item     | Value                                                                                                             |
| -------- | ----------------------------------------------------------------------------------------------------------------- |
| Features | Percy Warner Woods and Shelby Bottoms (LC2's woods), Cumberland River (LC2's lake), clay and copper deposits      |
| Downtown | A feature with no stocks: nobody can build on it and it holds nothing to harvest                                  |
| Cities   | red Germantown, green East Nashville, pink The Gulch, blue Sylvan Park, yellow 12 South; colours from the sandbox |
| Views    | Each city's plot plus one tile on every side, clipped to the map, as in LC2                                       |

Unlike LC2's map, where every city borders two features, Nashville is uneven
on purpose:

| City           | Borders                        |
| -------------- | ------------------------------ |
| Germantown     | river (1 tile)                 |
| East Nashville | Shelby Bottoms, river          |
| The Gulch      | copper deposit, river (1 tile) |
| Sylvan Park    | Percy Warner Woods, Downtown   |
| 12 South       | clay deposit, Percy Warner (1) |

Germantown and The Gulch have no woods, so they depend on gifts for lumber.
Germantown is the weakest city; playtesting decides whether its plot moves
(for example to (5,4), which borders four river tiles).

## For agents

### Format notes

- Ids are lowercase kebab-case.
- `map.tiles` has one string per row, top to bottom, and one character per
  tile. `.` is an empty tile; any other character maps to a feature id through
  `map.legend`. Tile `(x, y)` is `tiles[y][x]`.
- City plots and views are rectangles. A plot can't overlap another plot or a
  feature, and the city's view has to contain its plot.
- A building's `upkeep` and `output` apply each round it runs, and `output`
  can include stats such as `pollution: 2`. `adjacency` covers a nearby
  feature: whether the building needs one to be placed (`required`), what it
  takes from the feature (`draws`), what it adds to it (`affects`), and the
  extra output it gets (`bonusOutput`).
- A feature's `regrowth` holds, per stock, a `base` factor, a `min` factor and
  the `penalties` that lower it (GAME-RULES §9.3).
- `auction` and `stats` hold the rule parameters of GAME-RULES §13. A teacher
  can change all of them in the new-game form at `/teach`.

### LC2 source lines and renamed ids

Source lines, in `imports/api/links/methods.js` at LC2 commit `22b21c5`:

| Values                                          | Lines       |
| ----------------------------------------------- | ----------- |
| Starting stock (`ResetTeamResources`)           | L1581–L1659 |
| Building upkeep, output, adjacency              | L1342–L1404 |
| Map tiles, feature stocks, starting factors     | L1688–L1728 |
| Running buildings (`EatAndMake`)                | L884–L1056  |
| City stats (GAME-RULES §9.2)                    | L1060–L1098 |
| Regrowth factors, lake intake (§9.3)            | L1176–L1239 |
| Applying regrowth, lake spread to cities (§9.3) | L360–L424   |

A few names changed on the way over:

- Building ids: `claymine` → `clay-mine`, `foodfarm` → `farm`, and so on.
- City ids: `red-city` → `red`.
- Features: `woods1`/`woods2` → `west-woods`/`east-woods`, `mine1`/`mine2` → `clay-deposit`/`copper-deposit`.
- LC2 gave woods the feature kind `lumber`. Here it's `woods`.
