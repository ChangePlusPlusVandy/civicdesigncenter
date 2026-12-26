# Product requirements

| Field         | Value                                                                  |
| ------------- | ---------------------------------------------------------------------- |
| Status        | Active                                                                 |
| Applies to    | The whole product                                                      |
| Last reviewed | 2026-12-25                                                             |
| Related       | [`GAME-RULES.md`](GAME-RULES.md), [`ARCHITECTURE.md`](ARCHITECTURE.md) |

## 1. Scope

City Settlers is a browser-based, real-time, multiplayer city-planning
simulation for classrooms. Small teams each manage a city on a shared map,
acquire buildings through sealed-bid auctions, run them for resources, gift
resources to other teams, and balance resources against population,
pollution and happiness. The first scenario is set in Nashville. It is adapted
from LC2 / City Settlers.

This document defines users, interfaces, functional scope and non-functional
requirements. Game mechanics are in [`GAME-RULES.md`](GAME-RULES.md).

Out of scope:

- Native mobile apps; the product runs in a browser only.
- 3D graphics in the main game, which is a dashboard and map UI. The idle
  sandbox (REQ-008) draws a 3D map ([`IDLE-PROTOTYPE.md`](IDLE-PROTOTYPE.md)).
- A win state in the main game. The sandbox has leaderboards and a finale
  ([`IDLE-PROTOTYPE.md`](IDLE-PROTOTYPE.md)).
- Hex grids.
- Research operations: IRB, consent and study design.

## 2. Users

| User       | Context                                                               | Account                                            |
| ---------- | --------------------------------------------------------------------- | -------------------------------------------------- |
| Player     | High-school or middle-school student, 2–5 per team, up to 30 per game | None; room code + username + PIN                   |
| Teacher    | Runs and moderates the game from a laptop                             | Invite-only account; none in the sandbox (REQ-008) |
| Audience   | The whole classroom, watching the projector                           | None; read-only display                            |
| Researcher | Analyzes exported event logs after a session                          | None in the app; receives exports                  |

## 3. Interfaces

| ID      | Interface           | Route                      | Audience projection | Status                                                            |
| ------- | ------------------- | -------------------------- | ------------------- | ----------------------------------------------------------------- |
| REQ-001 | Home                | `/`                        | —                   | Implemented                                                       |
| REQ-002 | Join                | `/join`                    | —                   | Implemented                                                       |
| REQ-003 | City view           | `/city/:code`              | `team`              | Implemented                                                       |
| REQ-004 | Trade view          | `/play/:code`              | `team`              | Implemented                                                       |
| REQ-005 | Projector view      | `/projector/:code`         | `projector`         | Implemented                                                       |
| REQ-006 | Facilitator console | `/teach`, `/teach/:gameId` | `teacher`           | Implemented                                                       |
| REQ-007 | Walking skeleton    | —                          | —                   | Withdrawn (#91)                                                   |
| REQ-008 | Idle sandbox        | `/sandbox/*`               | —                   | Implemented; prototype ([`IDLE-PROTOTYPE.md`](IDLE-PROTOTYPE.md)) |

### 3.1 Join (REQ-002)

- REQ-010: The form MUST accept a room code of 4–8 characters `[A-Z0-9]`,
  normalized to upper case by `normalizeRoomCode` in `@cs/shared`.
- REQ-011: The form MUST accept a username of 2–24 characters, unique within
  the game and passing a server-side profanity filter.
- REQ-012: On success the client MUST store the player token in
  `localStorage`, show the player's PIN (REQ-013), and then open the city
  view.
- REQ-013: On first join the server MUST issue the player a random PIN
  (ARCH-030). A player MUST be able to re-join the same game with the same
  username and PIN.

### 3.2 City view (REQ-003)

The shared team view. Join lands every player here. It MUST provide:

- REQ-020: The team's map plot, with placed buildings and their running state.
- REQ-021: Building storage: won buildings not yet placed.
- REQ-022: The auction: open lots, the team's sealed bids, ready-up. A lot that
  the city has no free place for MUST say so.
- REQ-023: A city status panel: resources, population, pollution, happiness.
- REQ-024: A phase bar: round, phase, paused state, ready toggle and count.
- REQ-025: Gifting resources to another team, in every running phase (auction, build, resolve),
  with a notification when the team receives a gift. The notification SHOULD
  slide in, headed with the name of each city that gave, and screen readers
  hear each gift once. A gift that arrives while the projector is open SHOULD
  wipe into its gift list once; gifts listed when the page opens show at once.
  With reduced motion neither moves, and the text never fades.
- REQ-026: Gift history for the team.
- REQ-027: The expected change of each resource and of pollution if the round
  resolved now, as in LC2.
- REQ-028: After the auction, the result of every lot; after resolution, what
  each of the team's buildings made or why it was skipped. The lots the team
  won SHOULD be marked as its own.

### 3.2.1 Trade view (REQ-004)

LC2's player screen: only the trading, for a student's own device.

- REQ-029: It MUST show the phase, the city's status and gifting (REQ-023 –
  REQ-026). Every player may open it and trade; there is no trader role and no
  approval (RULE-102). The player's name button switches between this view and
  the city view.

### 3.3 Projector view (REQ-005)

- REQ-030: MUST show the whole world map with every city.
- REQ-031: MUST show the room code, round, phase and each city's public stats.
- REQ-032: MUST NOT show sealed bid amounts or any team-private data. As in
  LC2, it shows who gave to whom, newest first, without amounts.
- REQ-033: MUST NOT accept input.
- REQ-038: When the phase changes, the projector and the city and trade views
  SHOULD show the round and the new phase as a title card for about 2.6 s, with
  what to do now. The card MUST NOT block input, screen readers hear it once,
  and with reduced motion it shows without movement. Opening a page mid-phase
  shows no card. The projector SHOULD play a short sound with each card; the
  city and trade views and the console play none. The main game has no mute
  control: the computer's own volume sets it. A browser that was muted in the
  sandbox (REQ-008) stays silent on the projector too.
  Browsers allow sound only after a click or key press on the page, so the
  projector allows it on any, without adding a control (REQ-033). When the
  auction results first appear, the projector SHOULD reveal them one lot at a
  time, after the card has gone. On the city and trade views the build card
  SHOULD name the lots the team won, or say kindly that it won none, with what
  to do next in that view (the trade view has no map), and a win
  SHOULD add a short burst of confetti, without sound and never with reduced
  motion. When the round resolves, the projector SHOULD show beside each city
  what resolving changed in its public stats and wealth, such as "+3 people" (on
  a narrow screen, the column's icon in place of the name), revealed one city at
  a time after the card has gone, until the next phase. The reveal is a wipe,
  never a fade. Opening the projector mid-resolve shows no changes. Once the
  game has ended, the projector SHOULD show a closing card with whole-class
  totals from its projection: the round reached (if a round was played),
  buildings running, gifts given, people and pollution in all cities, what
  nature has left of each resource against the start, and why the game ended if nature ran out. It MUST NOT rank
  or name cities (§1: no win state). It takes the place of the auction results
  and the nature box, so it covers no city's stats and no gift (REQ-032). The
  card rises in after the title card only when the game ended while the page was
  open; a page opened after the end shows it at once, without movement. The
  teacher can show the class debrief in its place (§3.7).
- REQ-039: When a building is placed while a map is open, the projector, the
  city view and the teacher's map SHOULD show it landing: it pops up from its
  cell and a puff of dust spreads out and fades, in under 1 s, once. The
  building never fades, the dust is hidden from screen readers and takes no focus, and
  with reduced motion the building shows at once with no dust. Buildings
  already on the map when the page opens show without it.
- REQ-034, REQ-036, REQ-037: Withdrawn (#91), with REQ-007.

- REQ-035: A projector link MUST carry its credential in the URL fragment. The
  page MUST store it in `localStorage` and remove it from the address bar.

### 3.4 Facilitator console (REQ-006)

- REQ-040: Create a game from a scenario and obtain a room code.
- REQ-041: In the lobby: assign players to teams, rename or kick players,
  reset a seat, lock the room.
- REQ-042: Start the game, advance the phase, pause and resume, end the game.
- REQ-043: Show the full game state, including sealed bids.
- REQ-044: Open the projector view for the same game.
- REQ-045: Adjust a running game (GAME-RULES §12.1): lots, buildings, city
  resources and stats, feature stocks, and resets.
- REQ-046: Hide sealed bids by default, because a teacher may mirror the
  screen.
- REQ-047: Show the game's event log and download it (§3.6).
- REQ-048: Show the raw projection and the raw event log, live, for debugging.
  They hold sealed bids, so they stay hidden while bids are hidden (REQ-046).

### 3.5 Scenarios

- REQ-050: Rules data (resources, buildings, map, cities, starting stats) MUST
  come from a scenario JSON file validated by a zod schema.
- REQ-051: Teachers SHOULD be able to upload and download a scenario JSON file
  from the new-game form.
- REQ-052: The new-game form MUST let a teacher change a built-in scenario
  before creating the game: cities, starting stock and stats, auction
  parameters, buildings, features and city rules (GAME-RULES §13). It MUST
  show the cities, starting values and auction first and keep the rest
  collapsed.
- REQ-053: The form MUST validate the draft with `ScenarioSchema` and MUST NOT
  create a game from an invalid one.

### 3.6 Data export

Status: Implemented in the facilitator console.

- REQ-060: The teacher MUST be able to download, per game, the event log
  (`events.csv`) and the per-round snapshots (`snapshots.csv`) as CSV files
  (EVENTS §5.3).
- REQ-061: Research exports MUST identify players only by pseudonymous
  `participant_id`: the main game's `events.csv` and `snapshots.csv`, and the
  sandbox's event log. The sandbox's activity, reflection and JSON downloads
  name students, for the teacher's own records
  ([`IDLE-PROTOTYPE.md`](IDLE-PROTOTYPE.md) §For the teacher).

### 3.7 Class debrief

Once the game has ended, the class talks about how nature changed. There is
no win state (§1), so the debrief MUST NOT rank cities or single out a city's
choices to the class. Status: Implemented.

- REQ-070: Once the game has ended, the projector and team projections MUST
  carry the record of every resolved round (RULE-079), cut to what each
  audience may see: for the projector, each feature's stocks, each city's
  public stats and wealth, the buildings placed in all cities, and what each
  kind of building took from or added to each feature, summed over all
  cities (REQ-032); for a team, its own city's part and the features in its
  view (ARCH-029). Before the game ends both are `null`.
- REQ-071: When the teacher shows the debrief (RULE-137), the projector MUST
  show it in place of the closing card, and the closing card again when the
  teacher hides it; the projector takes no input (REQ-033). The debrief is a
  chart of each harvestable nature resource and of water pollution, summed
  over the features that hold it, at the start and at the end of each round,
  on one shared round axis, each row labelled directly with its name, where
  it is, the kind of building that took or added the most, and its value at
  the end, and marked where a feature's stock ran out; below it, the
  buildings placed and the gifts given in each round; and beside it up to 4
  questions for the class, each stating something that happened, such as
  "Fish in the Lake dropped from 50 to 12 by round 3. Which buildings used
  it most?" The map and the cities' public stats stay in view, smaller,
  below it (REQ-030, REQ-031). The chart MUST render with SVG and DOM
  (REQ-102), and screen readers get its numbers as a table. When the
  teacher shows it while the page is open, it SHOULD rise in, its rows wipe
  in one at a time and then each question; never a fade, and with reduced
  motion it shows at once. A page opened while it is shown shows it at once.
- REQ-072: Once the game has ended, the facilitator console MUST open on a
  Debrief tab with the same chart and questions, and a "Show on projector"
  control that shows or hides it on the projector, saying which one the
  projector shows.
- REQ-073: Once the game has ended, the city view's report MUST list the
  team's own city round by round: the buildings it won, how many of its
  buildings ran or were skipped, what they took from nature and where, the
  gifts it gave and got, and its people, happiness and pollution; and, for
  up to 2 resources beside it that fell over the game, how much the whole
  class's stock fell and how much of that its buildings took.

## 4. Non-functional requirements

| ID      | Category      | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-100 | Platform      | The product MUST run in the latest Chrome with no install. Other current browsers (Edge, Safari, Firefox) SHOULD work. Target devices: Chromebooks, tablets, laptops and (main game) phones.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| REQ-101 | Layout        | Every view MUST be usable at 1366×768 and 1280×800 (Chromebook) and on an iPad in portrait and landscape (768 px wide and up). Main-game player views SHOULD be usable at 360 px wide; the sandbox blocks phones (REQ-008). On a touch screen, controls SHOULD be at least 44×44 CSS px and form fields use 16 px text, so the page does not zoom in. A hint MUST NOT show only on hover, since a touch screen has none. Every view MUST reflow live when the window is resized or the device turned, without a reload. Numbers show a thousands separator (12,450) and fit their boxes up to the largest values a teacher can set (RULE-132). `npm run test:e2e:devices` checks every main-game view at these sizes, and resizes each one through them during a game. |
| REQ-102 | Performance   | Initial JavaScript SHOULD stay under 250 KB gzipped; the web build reports it and fails above that. The main game's map MUST render with DOM or SVG, not WebGL; the sandbox's is 3D (REQ-008).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| REQ-103 | Capacity      | One game MUST support 30 concurrent clients on one server instance (`npm run load-test`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| REQ-104 | Latency       | An accepted action SHOULD reach every audience within 500 ms on a classroom network.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| REQ-105 | Resilience    | A server restart MUST NOT lose an accepted action. Clients MUST resynchronize on reconnect (ARCHITECTURE §5).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| REQ-106 | Accessibility | Views SHOULD meet WCAG 2.2 AA; the browser tests run axe. A main-game map is one Tab stop; arrow keys move between tiles. A tab list or a radio group is one Tab stop; arrow keys move the choice.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| REQ-107 | Privacy       | The system MUST NOT store personal information about players beyond the username and, in the sandbox, reflection answers. Logs use pseudonymous IDs (EVENTS §2).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| REQ-108 | Security      | The server MUST validate every action and MUST NOT send any client data it is not allowed to see (ARCHITECTURE §4, §5).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| REQ-109 | Moderation    | Usernames MUST pass a profanity filter. Teachers MUST be able to kick, rename and lock the room.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| REQ-110 | Cost          | All hosting and services MUST run on free tiers or stakeholder-provided infrastructure.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
