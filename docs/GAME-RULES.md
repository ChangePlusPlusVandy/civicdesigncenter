# Game rules

| Field         | Value                                                                                  |
| ------------- | -------------------------------------------------------------------------------------- |
| Status        | Draft                                                                                  |
| Applies to    | `packages/engine`, `packages/shared` (scenario and intent schemas), `scenarios/*.json` |
| Last reviewed | 2026-12-25                                                                             |
| Related       | [`EVENTS.md`](EVENTS.md), [`scenarios/README.md`](../scenarios/README.md)              |

## 1. Scope

This document specifies the game state machine and the rules the engine
enforces. Rule **structure** is normative. Numeric **values** are scenario
data: `scenarios/lc2-default.json` holds LC2's values, except where §14 says
otherwise, and `scenarios/nashville-v1.json` holds the MVP values.
`scenarios/README.md` records how each LC2 value was ported. Values written as "LC2: …" below are
examples from `lc2-default`, not engine constants. §14 lists where the rules
differ from LC2. Every rule in this document is Implemented.

## For people

A plain summary of a game. The exact rules are in the next part; the IDs below
point to them.

Each team runs one city on a shared map. A game repeats three phases, and one
pass through them is a round:

| Phase   | What students do                                             | What the game does                                                 |
| ------- | ------------------------------------------------------------ | ------------------------------------------------------------------ |
| Auction | Place one secret bid on each building they want              | Sells each building to the highest bid the city can pay (RULE-054) |
| Build   | Place, remove, start and stop buildings on their city's plot | Checks the place and that the city has enough workers (RULE-063)   |
| Resolve | Look at the results                                          | Runs the buildings, updates each city, then regrows nature (§9)    |

- The teacher starts every phase. No timer does it (RULE-010).
- Every player can act for their team without approval (RULE-022).
- Teams can give resources to each other in all three phases. A gift is
  one-way: there are no offers to accept (RULE-100, RULE-102).
- Woods and water are shared. They regrow each round, and pollution from the
  cities beside them slows that down (§9.3).
- The game ends when the teacher ends it, or when everything on the map that
  can be harvested is used up (§11).

| To find                                     | Go to                                           |
| ------------------------------------------- | ----------------------------------------------- |
| What each building costs and makes          | §9.1                                            |
| How happiness and population change         | §9.2                                            |
| What a teacher can change in a running game | §12.1                                           |
| What a scenario can change                  | §13                                             |
| How this game differs from LC2              | §14                                             |
| The numbers in each scenario                | [`scenarios/README.md`](../scenarios/README.md) |

## For agents

The exact rules. Cite a rule by its ID.

### 2. Engine contract

- RULE-001: The engine exposes
  `reduce(scenario, state, action) → { ok: true, state, events } | { ok: false, error: RuleError }`.
- RULE-002: The engine is deterministic. The RNG (mulberry32, one `uint32` of
  state) lives in game state. Time enters only through `action.at`. The
  engine MUST NOT call `Math.random()`, `Date.now()` or `new Date()`, or
  perform I/O.
- RULE-003: `reduce` authorizes the action, converts it to events, and folds
  them into state with `applyEvent`. `applyEvent` is the only code that
  changes state.
- RULE-004: `replay(scenario, seed, events)` MUST reproduce the live state
  exactly, including `rng`. A log recorded with another seed or scenario is
  refused.
- RULE-005: Every event that consumes the RNG MUST carry the RNG state after
  it.
- RULE-006: On rejection the engine returns a `RuleError` with a stable
  `code` and does not change state.

An action is a validated client intent plus the server-supplied `actor` and
`at` (epoch milliseconds):

| Field     | Shape                                                                           |
| --------- | ------------------------------------------------------------------------------- |
| `type`    | Intent type (§12)                                                               |
| `payload` | Intent payload, validated by its zod schema in `packages/shared`                |
| `actor`   | `{ kind: "player", participantId, cityId }` or `{ kind: "teacher", teacherId }` |
| `at`      | Integer; server time                                                            |

- RULE-007: The engine works in scenario city ids. The server maps a player's
  team to its city through `teams.city_key` before calling the engine, and
  maps city ids back to team rows when it persists events.
- RULE-008: The engine is modular. Content (resources, buildings, features,
  map, cities, starting values) and rule parameters (§13) are scenario data.
  A scenario that passes `ScenarioSchema` MUST run without engine changes.

`RuleError` codes:

| Code                   | Meaning                                             |
| ---------------------- | --------------------------------------------------- |
| `UNKNOWN_ACTION`       | Action type has no rule                             |
| `WRONG_SCENARIO`       | State or log belongs to another scenario or seed    |
| `FORBIDDEN`            | Actor kind may not take this action                 |
| `INVALID_TARGET`       | Target is not valid, such as a gift to yourself     |
| `WRONG_PHASE`          | Action not allowed in the current phase             |
| `GAME_PAUSED`          | Action not allowed while paused                     |
| `NOT_PAUSED`           | Action requires a paused game                       |
| `GAME_ENDED`           | The game has ended; every action is rejected        |
| `UNKNOWN_CITY`         | City id not in the scenario                         |
| `UNKNOWN_RESOURCE`     | Resource id not in the scenario                     |
| `INVALID_AMOUNT`       | Amount out of range                                 |
| `NOT_ENOUGH_RESOURCES` | The city lacks the stock                            |
| `UNKNOWN_LOT`          | The lot is not open                                 |
| `UNKNOWN_BUILDING`     | No such building or building type                   |
| `UNKNOWN_FEATURE`      | Feature id not in the scenario                      |
| `NOT_YOUR_BUILDING`    | The building belongs to another city                |
| `ALREADY_PLACED`       | The building already stands on a tile               |
| `NOT_PLACED`           | The building is in storage                          |
| `INVALID_CELL`         | The tile is not on the city's plot                  |
| `CELL_OCCUPIED`        | The tile holds a building                           |
| `NEEDS_FEATURE`        | The building must touch a feature it does not touch |
| `NOT_ENOUGH_WORKERS`   | Running the building needs more people (RULE-063)   |

### 3. Lifecycle and phases

| Field    | Values                                          |
| -------- | ----------------------------------------------- |
| `phase`  | `lobby`, `auction`, `build`, `resolve`, `ended` |
| `paused` | boolean; the phase is kept while paused         |
| `round`  | integer ≥ 1 (`start.round` in the scenario)     |

The running phases are `auction`, `build` and `resolve`.

| From               | Trigger                                   | To                           | Events                                                              |
| ------------------ | ----------------------------------------- | ---------------------------- | ------------------------------------------------------------------- |
| `lobby`            | Teacher `startGame`                       | `auction`, round 1           | `game.started`, `phase.advanced`, `auction.lot_added` × n           |
| `auction`          | Teacher `advancePhase`                    | `build`                      | `auction.lot_won` or `auction.lot_unsold` per lot, `phase.advanced` |
| `build`            | Teacher `advancePhase`                    | `resolve`                    | Resolution events (§9), `phase.advanced`                            |
| `resolve`          | Teacher `advancePhase`                    | `auction`, round + 1         | `round.ended`, `phase.advanced`, `auction.lot_added` × n            |
| `resolve`          | Teacher `advancePhase` and RULE-090 holds | `ended`                      | `round.ended`, `game.ended` (`resources_exhausted`)                 |
| Running            | Teacher `pauseGame` / `resumeGame`        | Same phase, `paused` toggled | `game.paused` / `game.resumed`                                      |
| `lobby` or running | Teacher `endGame` (paused or not)         | `ended`                      | `game.ended` (`teacher`)                                            |

- RULE-010: Only the teacher advances phases. No phase advances on a timer.
- RULE-011: Resolution (§9) runs when the teacher advances out of `build`.
- RULE-013: `advancePhase { from? }` may name the phase the teacher sees. When
  the game is in another phase, the engine rejects it with `WRONG_PHASE`, so
  two teacher devices cannot skip a phase.
- RULE-012: The engine records when the current phase began
  (`phaseStartedAt`, from `at`).

### 4. Cities and players

- RULE-020: A team plays one scenario city. A game has at most as many teams
  as the scenario has cities (LC2: `red`, `green`, `pink`, `blue`, `yellow`).
- RULE-021: A player who joins is put on the team with the fewest players. The
  teacher may move a player to another team or off every team at any time
  before the game ends.
- RULE-022: Every player may take every player action for their team. No
  player action requires approval from teammates.

### 5. Map

- RULE-030: The map is a grid of tiles (LC2: 16×16) with 4-neighbour
  adjacency. Tile `(x, y)` is `map.tiles[y][x]`; characters map to features
  through `map.legend`.
- RULE-031: Each city owns one rectangular plot (LC2: 4×4). A city may place
  buildings only on empty tiles of its own plot. Plots do not overlap each
  other or a feature.
- RULE-032: Each city has a rectangular view that contains its plot. A
  city's projection includes only the tiles in its view (`visibleTiles`), with
  the full stocks of every feature that is at least partly in view and the
  city's own buildings. As in LC2, a city does not see other cities'
  buildings. The projector and the teacher see the whole map.
- RULE-033: Features have a `kind` (LC2: `woods`, `water`, `clay-deposit`,
  `copper-deposit`; a scenario may name others, RULE-008), finite `stocks`
  shared by all cities, and a per-stock regrowth factor applied once per round
  (§9.3).
- RULE-034: After regrowth, each stock is `floor(stock × factor)`. There is
  no upper cap, and a stock never goes below 0.

| Feature (LC2)                    | Kind    | Stocks                 | Base regrowth (§9.3)      |
| -------------------------------- | ------- | ---------------------- | ------------------------- |
| `west-woods`, `east-woods`       | `woods` | lumber 100, animals 30 | lumber ×1.1, animals ×1.2 |
| `lake`                           | `water` | fish 50, pollution 0   | fish ×1.2, pollution ×0.7 |
| `clay-deposit`, `copper-deposit` | deposit | clay 30 / copper 30    | none                      |

### 6. Resources and stats

- RULE-040: City resources (LC2): `lumber`, `clay`, `copper`, `food`. Nature
  resources: `fish`, `animals`. All amounts are integers ≥ 0.
- RULE-041: City stats: `population` (integer ≥ 0), `happiness` (number; a
  scenario's starting value is a whole number), `pollution` (integer ≥ 0).
- RULE-042: `wealth` is the sum of a city's resources except `food` (LC2:
  `clay + lumber + copper`).
- RULE-043: Starting values come from `scenario.start` (LC2: 4 of each
  resource, population 3, happiness 5, pollution 0).

### 7. Auction phase

- RULE-050: When the auction phase opens, the engine draws lots at random
  from the scenario's buildings with the seeded RNG. Each lot is
  one building priced in one randomly drawn resource (`auction.lot_added`).
  A target is drawn from the scenario's `auction.lots` range (§13), and new
  lots fill the auction up to it. Unsold lots stay open and count towards the
  target. At least one new lot is drawn unless `max` lots are already open.
- RULE-051: A city places at most one sealed bid per lot: an integer from
  `auction.minBid` (≥ 1) to its current stock of the lot's resource
  (`auction.bid_changed`). `clearBid` withdraws a bid; the event records it
  as `after: 0`.
- RULE-052: A city sets or clears `ready` in `auction` and `build`
  (`auction.ready_set`). Every phase change clears it. The ready count is
  public; bid amounts are not. Ready is advice to the teacher and never
  advances a phase (RULE-010).
- RULE-053: Sealed bids are visible only to the bidding city and the teacher
  until the lot resolves.
- RULE-054: Bids resolve when the teacher advances out of `auction`, lot by
  lot in draw order. The highest bid the city can still afford wins; the
  winner pays the bid and the building enters its storage
  (`auction.lot_won`). Stock is re-checked per lot, so earlier wins reduce
  what a city can pay later.
- RULE-055: If two or more cities tie for the highest affordable bid, nobody
  wins, each tied city pays the scenario's `auction.tieCost` in the lot's
  resource (never more than its bid), and the lot stays in the auction
  (`auction.lot_unsold`, `reason: tie`). A lot with no affordable bid is
  unsold with `reason: no_bids`.

### 8. Build phase

- RULE-060: A city places a building from storage on an empty tile of its plot
  (`building.placed`). A building whose `adjacency.required` is true MUST be
  4-adjacent to a feature of its `featureKind`. A placed building starts
  stopped and cannot move.
- RULE-061: A city may remove a building it owns (`building.removed`). The
  building is destroyed, as in LC2; it does not return to storage.
- RULE-062: A city toggles a placed building between running and stopped
  (`building.toggled`).
- RULE-063: The sum of `workers` over running buildings MUST NOT exceed the
  city's population. A toggle that would exceed it is rejected. When a
  population falls, the most recently acquired running buildings that no
  longer fit are stopped.

### 9. Resolve phase

Resolution runs once per round, in this order:

1. Production (RULE-070).
2. City stats (RULE-080 to RULE-086).
3. Feature regrowth (§9.3).
4. Per-round snapshot (`round.snapshot`).

#### 9.1 Production

- RULE-070: Each running building pays its `upkeep` and adds its `output`. If
  it is adjacent to a feature of its `adjacency.featureKind`, it also takes
  `draws` from that feature's stocks, adds `affects` to them, and adds
  `bonusOutput`. Buildings run in the order they were acquired. When the
  feature's stock is less than `draws`, a building whose adjacency is
  required is skipped, and any other building runs without `draws`,
  `affects` and `bonusOutput`. A building that cannot pay its upkeep is
  skipped. Every running building emits `production.building_ran` with
  inputs, outputs and either the result or a `skipReason` (`no_workers`,
  `upkeep`, `feature_depleted`). A negative output takes away at most what
  the city holds after its upkeep, so no resource or stat goes below 0.

| Building (LC2) | Upkeep           | Output                 | Adjacent feature | Required | Draws     | Affects      | Bonus output            |
| -------------- | ---------------- | ---------------------- | ---------------- | :------: | --------- | ------------ | ----------------------- |
| `clay-mine`    | 2 lumber, 2 food | 5 clay, +2 pollution   | `clay-deposit`   |    no    | 2 clay    | —            | +2 clay, −1 pollution   |
| `copper-mine`  | 2 lumber, 2 food | 5 copper, +2 pollution | `copper-deposit` |    no    | 2 copper  | —            | +2 copper, −1 pollution |
| `farm`         | 2 lumber, 1 clay | 4 food                 | `water`          |    no    | —         | +2 pollution | +2 food                 |
| `fishing-camp` | 1 copper         | 5 food                 | `water`          |   yes    | 2 fish    | —            | —                       |
| `hunting-camp` | —                | 3 food                 | `woods`          |   yes    | 2 animals | —            | —                       |
| `lumber-camp`  | 1 clay           | 5 lumber               | `woods`          |   yes    | 3 lumber  | —            | —                       |

Every LC2 building needs 1 worker.

#### 9.2 City stats

Applied per city after production (LC2 formulas):

- RULE-080: Food upkeep: the city consumes `floor(population / 2)` food. If
  it has less food than that, its food becomes 0. No other penalty applies;
  the shortfall acts only through RULE-081.
- RULE-081: Happiness: let
  `h = (food / population + wealth) / (pollution × population)`. If `h > 1`,
  happiness +1; if `h < 0.5`, happiness −1. When the denominator is 0, `h` is
  treated as greater than 1. Happiness does not go below 0.
- RULE-082: Population: let `p = happiness / population`. If `p > 1.5`,
  population +1; if `p < 1`, population −1. Population does not go below 0.
- RULE-083: City pollution falls by 1 if it did not change during the round.
- RULE-084: A city with population above a scenario threshold gains extra
  crowding pollution each round (LC2: `floor((population − 6) / 2)` above
  population 7).
- RULE-085: City pollution spreads to adjacent water features, and water
  pollution spreads back to adjacent cities; both run during regrowth
  (RULE-088). LC2: a water feature gains `floor(adjacent city pollution / 6)`;
  above 6 pollution, it adds `floor(water pollution / 6)` to each adjacent
  city.
- RULE-086: Each city emits `round.city_stats` with `before`, `after` and the
  factors applied.

#### 9.3 Feature regrowth

Regrowth factors respond to pollution, so polluting cities and over-harvesting
deplete shared nature (LC2 `replenish.resources`).

- RULE-087: Each stock's factor is its scenario base, minus any penalties
  below, and never less than its scenario minimum. Factors are recomputed
  every round from the state at the start of regrowth; they do not
  accumulate.
- RULE-088: Regrowth runs per feature in this order:
  1. Compute every factor (RULE-087, RULE-089).
  2. Water features take in city pollution (RULE-085).
  3. Apply the factors (RULE-034).
  4. Water pollution spreads back to adjacent cities (RULE-085).
- RULE-089: Penalties (LC2 values). `P` is the total pollution of the cities
  adjacent to the feature.

| Stock           | Base | Penalty                                                              | Minimum |
| --------------- | ---- | -------------------------------------------------------------------- | ------- |
| water fish      | 1.2  | `0.03 × water pollution`                                             | 0       |
| water pollution | 0.7  | none                                                                 | —       |
| woods lumber    | 1.1  | `floor(P / 4) / 10` when `P > 4`                                     | 0.6     |
| woods animals   | 1.2  | `floor(P / 3) / 10` when `P > 4`; set to minimum when lumber is < 30 | 0.5     |

### 10. Gifts

- RULE-100: A player may gift resources from their city to another city at
  any time while the game is running, in every running phase. Gifts are
  rejected in `lobby`, while paused, and after the game ends. Gifts are the
  only form of trade.
- RULE-101: Intent `giftResource { to, resource, amount }`: `to` is a scenario
  city id other than the sender's, `resource` is a city resource id, and
  `amount` is an integer ≥ 1 not exceeding the sender's stock.
- RULE-102: A gift applies immediately and needs no approval. It is one-way;
  there is no offer/accept flow and no trade id.
- RULE-103: The recipient city is notified in the UI. Whether the notification
  has been read is client-only state.

### 11. End conditions

- RULE-090: When a round ends, the game ends with reason
  `resources_exhausted` if every harvestable stock on the map is 0
  (pollution is not a resource). A scenario with no harvestable stocks never
  ends this way.
- RULE-091: The teacher may end the game at any time before it has ended
  (reason `teacher`).

### 12. Action permissions

| Intent                                                                         | Actor   | Phases             | While paused |
| ------------------------------------------------------------------------------ | ------- | ------------------ | ------------ |
| `startGame`                                                                    | teacher | `lobby`            | —            |
| `advancePhase`                                                                 | teacher | running            | rejected     |
| `pauseGame`                                                                    | teacher | running            | rejected     |
| `resumeGame`                                                                   | teacher | running            | required     |
| `endGame`                                                                      | teacher | `lobby`, running   | allowed      |
| `giftResource`                                                                 | player  | running            | rejected     |
| `placeBid`, `clearBid`                                                         | player  | `auction`          | rejected     |
| `setReady`                                                                     | player  | `auction`, `build` | rejected     |
| `placeBuilding`                                                                | player  | `build`            | rejected     |
| `removeBuilding`, `toggleBuilding`                                             | player  | `build`            | rejected     |
| `removeBuilding`, `toggleBuilding`                                             | teacher | running            | allowed      |
| `addLot`, `removeLot`, `grantBuilding`, `adjustCity`, `adjustFeature`, `reset` | teacher | running            | allowed      |

Moderation intents are not engine actions; ARCH-043 covers them.

- RULE-110: Permissions are checked in this order: unknown action, game
  ended, actor kind, paused, phase. The first failing check sets the error
  code.
- RULE-111: The permissions table is typed over every intent type, so an
  intent without a rule does not compile.

#### 12.1 Teacher adjustments

These replicate LC2's admin panel.

- RULE-130: The teacher may adjust a running game at any phase, paused or
  not. Every adjustment is logged with its before and after values.
- RULE-131: `addLot { buildingType?, resource? }` opens one more lot; a field
  that is left out is drawn with the seeded RNG. It may exceed
  `auction.lots.max`. `removeLot { lot }` withdraws a lot and its bids.
- RULE-132: `adjustCity { city, key, value }` sets one resource or stat of a
  city, and `adjustFeature { feature, stock, value }` sets one stock of a
  feature, to an integer from 0 to 9999. RULE-063 applies after a population
  is lowered.
- RULE-133: `grantBuilding { city, buildingType, cell? }` gives a city a
  building, on a tile that RULE-060 allows or, without `cell`, in storage.
- RULE-134: `reset { what: "cities" }` gives every city the scenario's
  starting resources and stats and keeps its buildings. RULE-063 applies
  after a population is lowered.
- RULE-135: `reset { what: "features" }` restores every feature's starting
  stocks.
- RULE-136: `reset { what: "buildings" }` destroys every owned building and
  keeps the open lots.

### 13. Scenario rule parameters

- RULE-120: Rule parameters live in the scenario, next to its content, so a
  settings interface can edit them as data. The engine MUST read them from
  the scenario and MUST NOT hard-code them.
- RULE-121: A game keeps its own copy of its scenario, taken when the game is
  created. Later edits to a scenario do not change existing games.
- RULE-122: A scenario MUST stay within the limits the customizer offers,
  defined once in `SCENARIO_RANGES` (`packages/shared`): starting resources
  and stats 0–999, feature stocks 0–9999, building amounts −99 to 99 (upkeep,
  draws and workers 0–99). Ids are at most 64 characters and never name an
  `Object.prototype` property. Names are 1–60 characters with no control or
  format characters; a description is at most 500 characters. A scenario
  has 1 to 30 cities (one per player at most). These limits apply where a
  scenario comes in (creating a game, the customizer). A game's stored copy
  (RULE-121) is loaded without them, so a game created earlier still opens.

| Parameter                                          | Used by             | `lc2-default`       |
| -------------------------------------------------- | ------------------- | ------------------- |
| `auction.lots` (`min`, `max`)                      | RULE-050            | 3 to 6              |
| `auction.minBid`                                   | RULE-051            | 1                   |
| `auction.tieCost`                                  | RULE-055            | 1 (LC2: 0)          |
| `stats.*` thresholds, factors                      | RULE-080 – RULE-085 | LC2 formulas (§9.2) |
| `features[].regrowth` (`base`, `min`, `penalties`) | RULE-087 – RULE-089 | §9.3                |
| `start`                                            | RULE-043            | §6                  |

### 14. Differences from LC2

The rules follow LC2's code, except for these known, deliberate differences:

| Topic                         | LC2                                                                                                  | Here                                                                        | Rule               |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------ |
| Lots                          | The teacher adds each lot by hand                                                                    | Drawn when the auction opens; the teacher can add more                      | RULE-050, RULE-131 |
| Bid of 0                      | Accepted, but never wins                                                                             | Rejected; `clearBid` withdraws a bid                                        | RULE-051           |
| Tied bid                      | Nobody pays                                                                                          | Each tied city pays `auction.tieCost`                                       | RULE-055           |
| Too few workers               | Only the city page checks; from the teacher's map a building can be switched on, and is then skipped | The rules check, for the teacher too                                        | RULE-063           |
| Order in which buildings run  | Unsorted, in practice the order the lots were created                                                | The order the buildings were acquired                                       | RULE-070           |
| Mine beside a used-up deposit | Still pollutes 1 less                                                                                | Gets no bonus                                                               | RULE-070           |
| Happiness, no pollution       | A city that starts the round's stats with pollution 0 counts as 1                                    | Uses the pollution after decay and crowding; 0 counts as `h` greater than 1 | RULE-081           |
| City without people or food   | Stays empty while happiness is 0                                                                     | Happiness rises and one person moves in                                     | RULE-081, RULE-082 |
| Crowded city, no pollution    | The fall of 1 cancels 1 crowding pollution                                                           | Pollution stops at 0 before crowding adds to it                             | RULE-083, RULE-084 |
| When nature regrows           | When the auction resolves, before buildings run                                                      | Last in resolve                                                             | RULE-088           |
| First regrowth                | Uses starting factors (animals ×1.1, pollution ×0.8)                                                 | Uses the recomputed factors, like every round                               | RULE-087           |
| Pollution back from water     | From the level before the water recovers                                                             | From the level after                                                        | RULE-088           |
| Fish factor                   | No minimum, so the stock can turn negative                                                           | Stops at 0                                                                  | RULE-089           |
| Regrowth rounding             | Floating-point error can lose 1 of any stock (90 × 0.7 gives 62)                                     | Rounded before the floor (63)                                               | RULE-034           |
| End of the game               | None; the teacher can only pause                                                                     | The teacher ends it, or every harvestable stock is 0                        | RULE-090, RULE-091 |
