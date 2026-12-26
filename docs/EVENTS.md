# Event log

| Field         | Value                                                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status        | Draft                                                                                                                                               |
| Applies to    | `packages/engine` event types, `events` table, event catalog (`packages/shared/src/catalog.ts`), data export; §7: `packages/idle`, `sandbox_events` |
| Last reviewed | 2026-12-25                                                                                                                                          |
| Related       | [`ARCHITECTURE.md`](ARCHITECTURE.md) §4, [`GAME-RULES.md`](GAME-RULES.md)                                                                           |

## 1. Scope

This document is the event contract shared by the engine, the server and the
data export: what is logged, the envelope every row carries, the canonical
enumerations and the payload of each event type. The engine emits payloads
exactly as specified in §5; the server wraps them in the envelope (§3) and
validates them against the catalog before writing. The log is research data
and the input to replay (RULE-004) and export (§5.3).

## 2. Logging rules

- EVT-001: Every state-changing game action MUST produce at least one event:
  bids, ready-up, placement, removal, toggles, gifts, phase changes, pause and
  resume, round resolution, game start and end, and teacher moderation.
- EVT-002: Pure UI interactions MUST NOT be logged: opening panels, hovering,
  scrolling, marking a gift notification as read.
- EVT-003: Rejected attempts MUST be logged with `outcome: rejected` and an
  `error_code`, in their own transaction, with no state change. Malformed
  messages and players without a team are exempt (ARCH-014).
- EVT-004: Every change MUST record the value before and after, or the delta
  when the full value is large.
- EVT-005: Events caused by a player action MUST carry `team_id` and the
  acting player's `participant_id`.
- EVT-006: System events MUST carry their inputs and the reason for their
  outcome, such as a building skipped for lack of workers.
- EVT-007: A full `round.snapshot` MUST be written at the end of every round.
- EVT-008: Events MUST NOT contain personal information. Players appear only
  as pseudonymous `participant_id`s; usernames are never logged. The one
  exception is the sandbox's `reflection.submitted` (§7.3): it keeps the
  student's answer as written, so it holds whatever the student types.
- EVT-009: Coverage MUST be at least equivalent to LC2's logger (its live
  `acts` collection), verified by a test that plays a game with every event type.
- EVT-010: Each payload type has one zod schema in the event catalog. A
  change to a payload shape MUST increment `schema_version`.
- EVT-011: Payload fields that name a team (`team`, `fromTeam`, `toTeam`,
  `tiedTeams`) hold the team's **scenario city id** (string, for example
  `red`). The envelope identifies the team by its integer row id.
  The server maps between them through `teams.city_key`.
- EVT-012: Lifecycle payloads carry `at`, the action time the engine received
  (epoch milliseconds), so replay never infers time.

## 3. Envelope

| Column             | Type              | Rule                                                                    |
| ------------------ | ----------------- | ----------------------------------------------------------------------- |
| `event_id`         | bigint            | Primary key                                                             |
| `game_id`          | integer           | Required                                                                |
| `seq`              | integer ≥ 1       | Per game, gapless; unique with `game_id`                                |
| `version`          | integer ≥ 0       | Snapshot version this event produced; unchanged for rejected events     |
| `round`            | integer ≥ 1       | Round in effect when the action was taken, before it applied            |
| `phase`            | enum §4           | Phase in effect when the action was taken, before it applied            |
| `server_timestamp` | timestamptz       | Write time                                                              |
| `actor_type`       | enum §4           | Required                                                                |
| `participant_id`   | uuid, nullable    | Set only when `actor_type = player`                                     |
| `teacher_id`       | text, nullable    | Better Auth user id; set only when `actor_type = teacher`               |
| `team_id`          | integer, nullable | Acting team, or the team a system event concerns                        |
| `type`             | text              | Dotted name from §5                                                     |
| `outcome`          | enum §4           | Required                                                                |
| `error_code`       | text, nullable    | `RuleError` code or `INVALID` / `FORBIDDEN`; set only when rejected     |
| `client_action_id` | text, nullable    | From the client intent; not unique (one action can emit several events) |
| `payload`          | jsonb             | Schema per `type` (§5)                                                  |
| `schema_version`   | integer ≥ 1       | Payload schema version                                                  |

## 4. Enumerations

| Field                         | Values                                          | Notes                                                                                                                                  |
| ----------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `actor_type`                  | `player`, `teacher`, `system`                   | `player` and `teacher` match the engine's `actor.kind`. `system` marks events the engine derives during resolution (§5, Actor column). |
| `outcome`                     | `applied`, `rejected`                           |                                                                                                                                        |
| `phase`                       | `lobby`, `auction`, `build`, `resolve`, `ended` | Matches GAME-RULES §3. Pause is the `paused` flag, not a phase.                                                                        |
| `game.ended` `reason`         | `teacher`, `resources_exhausted`                | GAME-RULES §11                                                                                                                         |
| `auction.lot_unsold` `reason` | `tie`, `no_bids`                                | GAME-RULES RULE-055                                                                                                                    |

## 5. Event types

City ids, building ids, resource ids and lot ids are strings from the
scenario or the game state.

| `type`                      | Actor           | Emitted when                               | Payload                                                                                                                                                                              | LC2 key (`acts`)     | Status      |
| --------------------------- | --------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- | ----------- |
| `game.started`              | teacher         | `startGame`                                | `scenario` (scenario id string), `seed` (uint32), `at`                                                                                                                               | (new)                | Implemented |
| `game.paused`               | teacher         | `pauseGame`                                | `at`                                                                                                                                                                                 | (new)                | Implemented |
| `game.resumed`              | teacher         | `resumeGame`                               | `at`                                                                                                                                                                                 | (new)                | Implemented |
| `game.ended`                | teacher, system | `endGame`, or RULE-090 at round end        | `reason` (§4), `at`                                                                                                                                                                  | (new)                | Implemented |
| `phase.advanced`            | teacher         | Any phase transition except into `ended`   | `from`, `to` (§4 phases), `round` (round in effect after the change), `at`                                                                                                           | (new)                | Implemented |
| `round.ended`               | system          | Leaving `resolve`                          | `round`                                                                                                                                                                              | (new)                | Implemented |
| `round.snapshot`            | system          | End of every round (snapshot row)          | `teams`, `features`, `ownedFactories`, `publicFactories` (arrays of records)                                                                                                         | (end-of-round state) | Implemented |
| `round.city_stats`          | system          | Per city, during resolution                | `team`, `before`, `after` (each `{ resources, population, happiness, pollution }`), `happinessFactor`, `populationFactor` (null when the denominator is 0), `stopped` (building ids) | `cityStatUpdate`     | Implemented |
| `production.building_ran`   | system          | Per running building, during resolution    | `team`, `building`, `buildingType`, `inputs`, `outputs`, `feature` (id or null), `natureBefore`, `natureAfter` (stocks of that feature), `skipReason` (optional)                     | `buildingRun`        | Implemented |
| `auction.lot_added`         | system, teacher | Lot drawn into the auction, or `addLot`    | `lot`, `buildingType`, `resource`, `rng` (state after the draw), `location` (optional)                                                                                               | `addBuilding`        | Implemented |
| `auction.bid_changed`       | player          | City changes a sealed bid                  | `team`, `lot`, `resource`, `before`, `after`, `delta`, `requested`                                                                                                                   | `BidAct`             | Implemented |
| `auction.ready_set`         | player          | City sets or clears ready                  | `team`, `ready`, `before`                                                                                                                                                            | `bidCommit`          | Implemented |
| `auction.lot_won`           | system          | Lot resolves to a winner                   | `lot`, `team`, `buildingType`, `resource`, `amount`, `resourcesBefore`, `resourcesAfter`                                                                                             | `BuildingAcquire`    | Implemented |
| `auction.lot_unsold`        | system          | Lot ties or has no bids                    | `lot`, `buildingType`, `resource`, `tiedTeams`, `cost` (paid by each tied team), `reason` (§4)                                                                                       | (new)                | Implemented |
| `building.placed`           | player          | Building placed on a tile                  | `team`, `building`, `cell` (`{ x, y }`), `adjacency` (array of `{ building, cell }`), `features` (ids of the features it touches)                                                    | `buildingPlace`      | Implemented |
| `building.removed`          | player, teacher | Building removed                           | `team`, `building`, `cell` (null when it was in storage)                                                                                                                             | `removeBuilding`     | Implemented |
| `building.toggled`          | player, teacher | Running state changed or attempted         | `team`, `building`, `before`, `after`, `applied`                                                                                                                                     | `buildingToggle`     | Implemented |
| `trade.gift_sent`           | player          | Gift applied or attempted (running phases) | `fromTeam`, `toTeam` (city ids), `resource`, `amount`, `fromBefore`, `toBefore`                                                                                                      | `tradeResource`      | Implemented |
| `teacher.team_assigned`     | teacher         | Player moved to, from or between teams     | `participant`, `before`, `after` (city ids; null = no team)                                                                                                                          | (new)                | Implemented |
| `teacher.player_kicked`     | teacher         | Player kicked                              | `participant`, `team` (city id; null = no team)                                                                                                                                      | (new)                | Implemented |
| `teacher.player_renamed`    | teacher         | Player renamed                             | `participant`                                                                                                                                                                        | (new)                | Implemented |
| `teacher.seat_reset`        | teacher         | Seat reset                                 | `participant`                                                                                                                                                                        | (new)                | Implemented |
| `teacher.room_locked`       | teacher         | Room locked or unlocked                    | `before`, `after` (`games.locked`)                                                                                                                                                   | (new)                | Implemented |
| `round.feature_regrown`     | system          | Per feature with stocks, during resolution | `feature`, `before`, `after`, `factors` (stock → factor), `spill` (city → pollution added)                                                                                           | (new)                | Implemented |
| `teacher.lot_removed`       | teacher         | `removeLot`                                | `lot`                                                                                                                                                                                | (new)                | Implemented |
| `teacher.building_granted`  | teacher         | `grantBuilding`                            | `team`, `building`, `buildingType`, `cell` (null = storage)                                                                                                                          | (new)                | Implemented |
| `teacher.city_adjusted`     | teacher         | `adjustCity`                               | `team`, `key`, `before`, `after`                                                                                                                                                     | (new)                | Implemented |
| `teacher.feature_adjusted`  | teacher         | `adjustFeature`                            | `feature`, `stock`, `before`, `after`                                                                                                                                                | (new)                | Implemented |
| `teacher.cities_reset`      | teacher         | `reset` cities                             | `start` (`{ resources, stats }`)                                                                                                                                                     | (new)                | Implemented |
| `teacher.features_reset`    | teacher         | `reset` features                           | `features` (feature → stocks)                                                                                                                                                        | (new)                | Implemented |
| `teacher.buildings_cleared` | teacher         | `reset` buildings                          | `count`                                                                                                                                                                              | (new)                | Implemented |

- EVT-020: `auction.bid_changed.delta` MUST equal `after − before`.
  `requested` is the bid the player asked for; on a rejected attempt
  `before = after` and `requested` holds the attempted value.
- EVT-021: For `trade.gift_sent`, the values after the gift are
  `fromBefore − amount` and `toBefore + amount` when applied, and unchanged
  when rejected. A gift has no trade id.
- EVT-022: A skipped building (`skipReason` set) has empty `inputs` and
  `outputs` and `natureAfter = natureBefore`.
  `production.building_ran.outputs` holds the amounts applied, after a
  negative output is limited by RULE-070, not the scenario's `output`.
- EVT-023: On a rejected event nothing changes: `before` equals `after` when
  both are present, and a rejected `auction.ready_set` has `ready = before`.
- EVT-024: `building.toggled.applied` MUST agree with `outcome`: `true` when
  applied and `false` when rejected. `after` is the state after the action, so
  the requested state is always the opposite of `before`.
- EVT-025: Who acted is fixed by `actor_type`: `player` events set only
  `participant_id`, `teacher` events set only `teacher_id`, and `system` events
  set neither. The `events` table enforces this with a `CHECK` constraint.
- EVT-026: Typed names MUST NOT be logged, so `teacher.player_renamed`
  carries no before or after name (EVT-008). Token hashes are never logged.
  City names are part of the scenario; no action changes them during a game.
- EVT-027: The catalog validates payload shape only, not game rules, because
  rejected attempts carry invalid values and must still be logged.
- EVT-028: The catalog lists the actors each type allows (Actor column). The
  server MUST refuse to write an applied event whose `actor_type` is not
  listed for its type. Rejected attempts are exempt (EVT-003).
- EVT-029: `game.ended` has `actor_type: teacher` for reason `teacher` and
  `actor_type: system` for reason `resources_exhausted`.
- EVT-035: Payloads hold everything `replay` needs, so a game's applied events
  rebuild its state without the `teams` table (RULE-004). Moderation events
  (`teacher.team_assigned`, `teacher.player_*`,
  `teacher.seat_reset`, `teacher.room_locked`) change server rows only and are
  not replayed.

### 5.1 Shared payload shapes

| Shape           | Definition                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------ |
| Cell            | `{ x, y }`, integers                                                                       |
| Resources       | Map of resource name to integer amount                                                     |
| City stats      | `{ resources, population, happiness, pollution }`; `population` integer                    |
| RNG values      | `seed` and `rng` are integers from 0 to 4294967295 (uint32)                                |
| `at`            | Non-negative integer, epoch milliseconds                                                   |
| `round`         | Integer ≥ 1                                                                                |
| Building fields | `lot` and `building` hold the same building id; events never copy a full building document |

### 5.2 Provisional shapes

These payloads are Implemented. Their shape is the least certain part of the
catalog.

| Field                        | Current shape       | Would change if                                                                                     |
| ---------------------------- | ------------------- | --------------------------------------------------------------------------------------------------- |
| `auction.lot_added.location` | Any value, optional | The real LC2 shape is confirmed                                                                     |
| `building.placed.adjacency`  | Array of neighbours | Adjacency is defined as a bonus number                                                              |
| `round.snapshot` records     | Loose records       | The game state shape is fixed                                                                       |
| `auction.ready_set.ready`    | Boolean             | LC2 `commitState` turns out to be a string; the server maps it to a boolean when building the event |

### 5.3 CSV export

- EVT-036: `events.csv` has one row per event in `seq` order: the envelope (§3)
  without `event_id`, with the scenario city id in `city` in place of
  `team_id`, and the payload as JSON.
- EVT-037: `snapshots.csv` has one row per city per round from
  `round.snapshot`: `game_id`, `round`, `server_timestamp`, `city`,
  `population`, `happiness`, `pollution`, one column per resource,
  `buildings` and `buildings_running`.

## 6. LC2 parity

Field names come from a read-only export of the deployed LC2 app's `acts`
collection (names only; no values are copied into this repository).

- LC2 `key`, `time` and `gameCode` map to `type`, `server_timestamp` and
  `game_id`.
- The live LC2 key for bids is `BidAct` (`oldVal`, `newVal`, `change`); these
  map to `before`, `after`, `delta`.
- LC2 logs failed attempts only for trades (`success`) and toggles
  (`changed`). This log records rejections for every type (EVT-003).
- LC2 copies whole city and building documents into `buildingRun`,
  `buildingPlace` and `tradeResource`. This log records changed fields with
  before/after values and relies on per-round snapshots for full state.
- LC2 logs typed names (`localName`, `playerName`). This log records
  pseudonymous `participant_id`s only (EVT-008).
- LC2's `tradeResource.readBy` has no equivalent; notification read state is
  not logged (EVT-002).
- LC2's `buildingResource` is not a live key, so it has no event type.

### 6.1 Field mapping

`localName` is dropped everywhere (EVT-008). Fields not listed have no LC2
source and are computed by the server or engine: `requested`, `ready_set.before`,
`buildingType`, `lot_added.resource`, `rng`, `adjacency`, `removed.cell` (read
from map state), `inputs`, `outputs`, `skipReason`, `city_stats.before` and the
city stats factors.

| LC2 key           | LC2 field                                   | Log field                                                |
| ----------------- | ------------------------------------------- | -------------------------------------------------------- |
| `BidAct`          | `buildingId`, `bidKind`                     | `lot`, `resource`                                        |
| `BidAct`          | `oldVal`, `newVal`, `change`                | `before`, `after`, `delta`                               |
| `BidAct`          | `baseId`                                    | Envelope `team_id`                                       |
| `bidCommit`       | `commitState`, `baseId`                     | `ready`, envelope `team_id`                              |
| `addBuilding`     | `buildingId`, `location`                    | `lot`, `location`                                        |
| `addBuilding`     | `userId`                                    | Envelope `participant_id` or `teacher_id`                |
| `BuildingAcquire` | `buildingId`, `baseId`, `bidKind`, `bidVal` | `lot`, `team`, `resource`, `amount`                      |
| `BuildingAcquire` | `oldRes.*`, `newRes.*`                      | `resourcesBefore`, `resourcesAfter`                      |
| `buildingPlace`   | `building._id`, `newMap` tile x and y       | `building`, `cell`                                       |
| `removeBuilding`  | `buildingId`                                | `building`                                               |
| `buildingToggle`  | `buildingId`, `pastStatus`, `newStatus`     | `building`, `before`, `after`                            |
| `buildingToggle`  | `changed`, `baseId`                         | `applied`, envelope `team_id`                            |
| `tradeResource`   | `from`, `to` (full city documents)          | `fromTeam`, `toTeam` (city ids)                          |
| `tradeResource`   | `resource`, `amount`                        | `resource`, `amount`                                     |
| `tradeResource`   | `from.res[resource]`, `to.res[resource]`    | `fromBefore`, `toBefore`                                 |
| `tradeResource`   | `success`                                   | Envelope `outcome` and `error_code`                      |
| `buildingRun`     | `building._id`, `game.notes`                | `building`, `skipReason`                                 |
| `buildingRun`     | `game.pollution` before and after           | `outputs.pollution`, `round.city_stats`                  |
| `buildingRun`     | `game.res.*`                                | `inputs`, `outputs` and `round.snapshot`                 |
| `cityStatUpdate`  | `newRes.*`, `newPop`, `happiness`           | `after.resources`, `after.population`, `after.happiness` |

## 7. Idle-builder sandbox

Status: Implemented. The sandbox prototype
([`ARCHITECTURE.md`](ARCHITECTURE.md) §11) logs its own events to
`sandbox_events`. EVT-001 to EVT-003, EVT-008 and EVT-010 apply to it. Its
catalog is `packages/idle/src/catalog.ts`; `SCHEMA_VERSION` is 3 (version 2
added `building.upgraded_all` and the `reward` on `goal.achieved`; version 3
added `showDebrief` and `teacher.debrief_shown`).

### 7.1 Log row

| Field           | Type                          | Rule                                                                                                   |
| --------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| `seq`           | integer ≥ 1                   | Per game, gapless                                                                                      |
| `tick`          | integer ≥ 0                   | Tick in effect when the event was written                                                              |
| `at`            | integer ≥ 0                   | Write time, epoch milliseconds                                                                         |
| `actor`         | `player`, `teacher`, `system` | Required                                                                                               |
| `participantId` | uuid, optional                | Set for player events and an accepted `player.joined`                                                  |
| `city`          | city id, optional             | The team the event concerns; absent for game-wide events                                               |
| `type`          | text                          | Event type from §7.3, or the intent or change type of a rejected one                                   |
| `outcome`       | `accepted`, `rejected`        | Required                                                                                               |
| `errorCode`     | text, optional                | `RuleError` code, `BAD_REQUEST`, `INTERNAL`, or a code from EVT-039 or EVT-040; set only when rejected |
| `payload`       | object                        | Schema per `type` (§7.3)                                                                               |
| `schemaVersion` | integer ≥ 1                   | Catalog version; absent on rows written before the catalog                                             |

### 7.2 Rules

- EVT-030: The server MUST check every event against the catalog before it
  changes the state or writes the row. An engine event that fails the check
  fails its action with `INTERNAL` and changes nothing.
- EVT-031: A rejected attempt is logged under the intent's type with payload
  `{ intent }`, holding the intent as validated by ARCH-081.
- EVT-032: A message that fails validation is logged as `action.invalid`
  with an empty payload and `errorCode: BAD_REQUEST`. Nothing the client
  sent is stored.
- EVT-033: Display names never appear in a row. The server adds the actor's
  name to an event it sends only when the receiver is the teacher or the
  actor's current city is the event's `city`.
- EVT-034: Production, consumption and population changes on each tick are
  not logged per tick. City trends are kept in the game state
  (`history`) and exported with the season reports. The whole game's story
  for the debrief (`story`: samples of the commons and each city's people,
  happiness and pollution, and the moments that mattered) is kept in the
  state too, built from logged events and the state, so it adds no event
  types.
- EVT-038: The stored `trade.accepted` row keeps `fromBefore` and
  `toBefore`. The server MUST remove both fields from the event before
  sending it to any receiver other than the teacher, in live updates and in
  the recent events sent on connecting (REQ-108).
- EVT-039: A refused teacher roster change is logged under the change's type
  (`movePlayer`, `removePlayer` or `renamePlayer`) with payload `{ change }`,
  holding the change as validated by ARCH-081 without `name`, and its error
  code (`NOT_FOUND`, `BAD_REQUEST`, `BAD_NAME` or `NAME_TAKEN`).
- EVT-040: A refused join is logged as `player.joined` with an empty
  payload, no `participantId` and no `city`, and its error code
  (`BAD_NAME`, `NAME_TAKEN`, `GAME_ENDED`, `ROOM_LOCKED` or `GAME_FULL`). A
  join to a code no game holds is not logged.
- EVT-041: Town Crier stories (IDLE-PROTOTYPE "The Town Crier") are not
  logged. They are written from logged events and the game state and kept
  in the state, so they add no event types.

### 7.3 Event types

Payload ids (`playerId`, `buildingId`, `offerId`) are strings from the game
state. Bundles are `{ coins?, food?, wood?, clay?, copper? }` of integers ≥ 0.
A paid bundle is what a reward really added: goods stop at the storage cap,
so its amounts are numbers ≥ 0, may hold part of a unit, and leave out what
added nothing.

| `type`                   | Actor           | Emitted when                                    | Payload                                                                                          |
| ------------------------ | --------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `game.started`           | teacher         | Teacher starts the game                         | `cities` (city ids, 2–5)                                                                         |
| `game.speed_changed`     | teacher         | Teacher changes the speed                       | `before`, `after` (1, 2 or 4)                                                                    |
| `game.ended`             | teacher         | Teacher ends the game                           | `reason` (`teacher`)                                                                             |
| `game.restored`          | system          | A saved game is loaded after a restart          | `version`                                                                                        |
| `phase.advanced`         | teacher, system | Pause or resume, including the pause on restore | `from`, `to` (`lobby`, `running`, `paused`, `meeting`, `ended`)                                  |
| `player.joined`          | system          | A student joins; see EVT-040 for a refused join | none                                                                                             |
| `building.built`         | player          | A building is placed                            | `building` (full building), `cost` (bundle)                                                      |
| `building.upgraded`      | player          | A building goes up a level                      | `buildingId`, `kind`, `before`, `after` (levels 1–3), `cost` (bundle)                            |
| `building.upgraded_all`  | player          | "Upgrade all" raises a kind by one level        | `kind`, `count` (≥ 1), `upgrades` (each `buildingId`, `before`, `after`), `cost` (bundle, total) |
| `building.demolished`    | player          | A building is removed                           | `building`                                                                                       |
| `building.toggled`       | player          | A workplace is started or stopped               | `buildingId`, `before`, `after` (running, boolean)                                               |
| `market.bought`          | player          | A city buys from the class market               | `good`, `amount`, `price` (per unit), `total`                                                    |
| `market.sold`            | player          | A city sells to the class market                | `good`, `amount`, `price` (per unit), `total`                                                    |
| `trade.proposed`         | player          | A city offers a swap to another city            | `offer` (full offer)                                                                             |
| `trade.accepted`         | player          | The receiving city accepts                      | `offer`, `fromBefore`, `toBefore` (each `{ coins, goods }`; EVT-038)                             |
| `trade.declined`         | player          | The receiving city declines                     | `offerId`                                                                                        |
| `trade.cancelled`        | player          | The offering city withdraws                     | `offerId`                                                                                        |
| `trade.expired`          | system          | An open offer runs out of time                  | `offerId`                                                                                        |
| `meeting.started`        | teacher         | Teacher calls a Town Meeting                    | `season`, `policyIds` (1–3)                                                                      |
| `meeting.voted`          | player          | A city votes or changes its vote                | `policyId`, `before` (boolean or null), `after`                                                  |
| `meeting.closed`         | teacher         | Teacher closes voting                           | `season`, `passed`, `failed` (policy ids), `tally` (`{ yes, no }` per policy)                    |
| `policy.passed`          | teacher         | Per policy that passed at a meeting             | `policyId`                                                                                       |
| `city.policy_changed`    | player          | A city turns one of its own policies on or off  | `policyId` (city policy id), `before`, `after` (on, boolean)                                     |
| `season.ended`           | teacher         | A meeting closes the season                     | `season`                                                                                         |
| `event.triggered`        | teacher         | Teacher sets off a drought, festival or flood   | `kind`, `cities` (flooded city ids; flood only)                                                  |
| `commons.collapsed`      | system          | The river or a woods runs nearly empty          | `commons` (`river`, `westWoods`, `eastWoods`)                                                    |
| `commons.recovered`      | system          | A collapsed commons regrows enough              | `commons`                                                                                        |
| `goal.achieved`          | player, system  | A city reaches a goal                           | `goal` (goal id), `reward` (paid bundle; absent before version 2)                                |
| `reflection.submitted`   | player          | A student answers the season question           | `season`, `text` (1–400 characters)                                                              |
| `project.contributed`    | player          | A city pays into a civic project                | `projectId`, `owner` (city id, or null if shared), `given` (bundle)                              |
| `project.completed`      | player          | The last of a civic project's price is paid     | `projectId`, `owner` (city id, or null if shared)                                                |
| `land.unlocked`          | player, system  | A city's next field of land opens               | `field` (1 or 2), `reason` (`people` or `bought`), `cost` (coins; 0 if grown)                    |
| `moment.claimed`         | player          | A student taps a moment on their city's map     | `kind` (`trade-cart`, `harvest-help`), `startTick`, `reward` (paid bundle)                       |
| `research.started`       | player          | A city starts studying an idea                  | `researchId`, `cost` (coins), `doneTick`                                                         |
| `research.completed`     | system          | A study's time is up and the idea is learned    | `researchId`                                                                                     |
| `teacher.player_moved`   | teacher         | Teacher moves a student to another city         | `playerId`, `before`, `after` (city ids)                                                         |
| `teacher.player_removed` | teacher         | Teacher removes a student                       | `playerId`, `city`                                                                               |
| `teacher.player_renamed` | teacher         | Teacher renames a student                       | `playerId` (no names, EVT-033)                                                                   |
| `teacher.room_locked`    | teacher         | Teacher locks or unlocks the game               | `before`, `after` (locked, boolean)                                                              |
| `teacher.debrief_shown`  | teacher         | Teacher shows the debrief again, or hides it    | `before`, `after` (showing, boolean)                                                             |
| `action.invalid`         | player, teacher | A message fails validation (EVT-032)            | none                                                                                             |

Each intent a student or the teacher sends, and the event types it is
logged as when accepted. A refused one is logged under the intent's own
type (EVT-031). Every intent in the catalog's `clientIntentSchema` is listed
here once.

| Intent          | Actor   | Accepted as                                                         |
| --------------- | ------- | ------------------------------------------------------------------- |
| `build`         | player  | `building.built`                                                    |
| `upgrade`       | player  | `building.upgraded`                                                 |
| `upgradeAll`    | player  | `building.upgraded_all`                                             |
| `demolish`      | player  | `building.demolished`                                               |
| `toggle`        | player  | `building.toggled`                                                  |
| `marketBuy`     | player  | `market.bought`                                                     |
| `marketSell`    | player  | `market.sold`                                                       |
| `proposeTrade`  | player  | `trade.proposed`                                                    |
| `acceptTrade`   | player  | `trade.accepted`                                                    |
| `declineTrade`  | player  | `trade.declined`                                                    |
| `cancelTrade`   | player  | `trade.cancelled`                                                   |
| `vote`          | player  | `meeting.voted`                                                     |
| `setCityPolicy` | player  | `city.policy_changed` (one per policy turned on or off)             |
| `reflect`       | player  | `reflection.submitted`                                              |
| `contribute`    | player  | `project.contributed`, and `project.completed` when it pays the end |
| `research`      | player  | `research.started`                                                  |
| `buyLand`       | player  | `land.unlocked` (`reason` `bought`)                                 |
| `tapMoment`     | player  | `moment.claimed`; refused with `STORAGE_FULL` when it adds nothing  |
| `start`         | teacher | `game.started`                                                      |
| `pause`         | teacher | `phase.advanced`                                                    |
| `resume`        | teacher | `phase.advanced`                                                    |
| `closeMeeting`  | teacher | `meeting.closed`, `policy.passed` per rule passed, `season.ended`   |
| `end`           | teacher | `game.ended`                                                        |
| `setSpeed`      | teacher | `game.speed_changed`                                                |
| `startMeeting`  | teacher | `meeting.started`                                                   |
| `triggerEvent`  | teacher | `event.triggered`                                                   |
| `lockRoom`      | teacher | `teacher.room_locked`                                               |
| `showDebrief`   | teacher | `teacher.debrief_shown`                                             |

A player action may also log `goal.achieved` for a goal it completes.
