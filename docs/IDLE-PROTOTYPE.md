# Idle-builder prototype

| Field         | Value                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| Status        | Draft                                                                                                  |
| Applies to    | `packages/idle`, `apps/server/src/sandbox`, `apps/web/src/sandbox`, `apps/web/src/world`, `/sandbox/*` |
| Last reviewed | 2026-12-25                                                                                             |
| Related       | #26, #38, #48, [`ARCHITECTURE.md`](ARCHITECTURE.md) §11, [`EVENTS.md`](EVENTS.md) §7                   |

## Scope

A full, playable version of City Settlers as an idle
city builder with a shared commons, built to try the idea in a real class. It
runs at `/sandbox`, beside the main game, and shares no engine, tables or
routes with it (ARCHITECTURE §11).

## Why

LC2's loop teaches a good lesson (cities share a river and woods, and
overusing them hurts everyone), but playtests and its own notes showed:

- Resources were both money and materials, and bids were paid in a specific
  resource, so students couldn't price anything.
- Clay and copper had no use except feeding other buildings.
- Happiness and population came from hidden formulas.
- Most of a turn-based round was waiting for others to press Ready.

This prototype keeps the commons lesson and changes the rest:

- **One money.** Coins come from taxes, which happy residents pay.
- **Goods with jobs.** Food grows the population. Wood and clay build and
  upgrade. Copper unlocks level 2 and 3. A city stores up to 150 of each
  good; a market buy or an accepted trade that would overfill either city
  is refused, so no goods are lost.
- **Idle production.** Buildings produce every tick (2 s at ×1) while students
  build, upgrade and trade, so nobody waits for a turn.
- **Visible happiness.** It's a list of reasons, like "+10 Plenty of food" or
  "−6 Pollution", never a formula.
- **Teacher-run seasons.** A season ends with a **Town Meeting**: each city
  votes on rules (River Protection, Clean Air Act, Forest Reserve, Shared Park
  Fund, Free Trade), and passed rules change the game for everyone. Ending
  the game during a meeting closes it without a result.
- **Trades between cities.** A city offers a swap to another, which accepts
  or declines; an open offer expires after 90 ticks. The game keeps every
  open offer and each city's 4 most recently closed ones for its Trade tab;
  older offers are only in the research log, so a long game doesn't grow.
- **A class market.** Cities buy and sell goods for coins. Prices rise as
  the market runs low. A buy is priced at the stock it leaves behind and a
  sale at the stock it makes, so buying and selling straight back always
  costs coins.
- **Several ways to win.** Biggest, Happiest, Greenest and Best Trader, plus a
  shared Region Health bar.

## Maps

Every map is a 16×16 grid with five city slots, one river and two woods, so
the rules and balance carry over. Teachers pick one when creating a game.

- **Nashville** (the teacher form's default; the API uses The Valley when no
  map is given): the Cumberland River winds past
  Germantown, East Nashville and The Gulch; Percy Warner Woods line the west
  for Sylvan Park and 12 South; Shelby Bottoms sits by East Nashville; The
  Gulch has rail-yard copper and 12 South has clay.
  Germantown and The Gulch have no woods, so they must trade for wood.
  Downtown is a skyline nobody builds on, joined to East Nashville by a
  pedestrian bridge.
- **The Valley:** LC2's original map.

`map.test.ts` checks every map's design rules (land plots that don't overlap,
a river shared by 3+ cities, someone without woods, reachable deposits), and
the balance simulation runs on each map. Adding a city means adding a map
spec in `packages/idle/src/map.ts`.

## Each student's experience

- **An arrival shot.** The map opens on the whole region, turned a little,
  and the camera glides down into the student's city over about 2.5 s. Any
  drag, pinch or scroll takes the camera at once, and with reduced motion the
  map opens on the city.
- **Season title cards.** When a new season starts, the map and projector
  show "Season N" like a chapter heading, with what the Town Meeting decided
  ("New rules: River Protection."), while the camera pulls back a little and
  settles. Screen readers hear it once; reduced motion shows the card without
  movement, and opening the page mid-season shows no card. The same camera
  move marks each goal a student's city completes, with the confetti.
- **Light that turns with the seasons.** The first season has the map's usual
  light; the next are bright, golden and cool, and round again, fading over
  about 2.5 s when a season starts (at once with reduced motion). It's a
  mood only: the game has no weather.
- **A first-day tutorial**: six hands-on steps (their land, supplies, build a
  farm, build houses, the City tab, sharing the river). Action steps finish
  when the city really does them, the control to use pulses, and it can be
  skipped.
- **Buildings land with a puff of dust.** A new building pops up with a
  ring of dust that spreads out and fades in under a second (not with
  reduced motion).
- **An advisor** suggests the single most useful next step ("Start with food:
  a Farm feeds your people"), with a button that does it. Problems come first
  (hunger, full homes, no workers, pollution, a used-up river); ideas can be
  dismissed.
- **A town garden.** The town hall grows 0.5 food a day, so a new city feeds
  its first people while students learn, but it needs farms to grow.
- **Your team.** Who shares your city, what each person has done (built,
  upgraded, traded, used the market, voted, reflected), and a feed like "Ana
  built a Farm". Names reach only teammates and the teacher: other cities
  and the projector see no names, and an event about a city carries a name
  only when the student who caused it is on that city. The research log
  stays pseudonymous.
- **Trends.** Sparklines for people, happiness, pollution and region health.
- **Reflection.** Each season report asks one question (for example "Did your
  city's choices help or hurt the other cities?"). Answers go to the teacher
  console, which also shows each student's activity, and to teammates. An
  answer is 1 to 400 characters and may keep line breaks and tabs.
- **Sound and celebration.** Small synthesized sounds (no files) for builds,
  coins, trades, goals and meetings, quiet by default with a mute button;
  confetti for goals and accepted trades.

## For the teacher

- **A "How to run a game" checklist** that ticks itself off as the class plays.
- **A projector tour.** While the game runs, the projector's camera glides
  from city to city every 12 s, with a caption of the city's name, people and
  happiness, so the class sees every town. It stops for meetings, pauses and
  the end of the game, and with reduced motion the projector keeps the whole
  map.
- **A Town Meeting card.** When the teacher opens a meeting, the projector
  shows "Town Meeting · Time to vote" with the rules on the ballot, like the
  season card, so the class knows to stop and talk.
- **Stings on the projector.** The projector, usually the room's speakers,
  plays a short synthesized sting for each new season, each Town Meeting and
  the finale (the finale's only if the game ended while it was open). Student
  devices stay quiet for these, so 30 tablets don't all play at once.
  Browsers allow sound only after a click on the page, so click the projector
  once at the start.
- **A finale.** When the game ends, the projector's camera pulls back over the
  whole region and orbits slowly, and a closing card shows how many seasons
  the class played and who led each leaderboard (every city tied for first is
  named; a board where nobody scored, such as no trades at all, is left out).
  With reduced motion the camera and card stay still.
- **Class data downloads**: student activity and reflections (with
  names, for the teacher's own records), city trends, the event log
  (pseudonymous, for research), or everything as JSON. CSVs defuse text a
  spreadsheet would run as a formula.

## Growing a city

These rules make a city's growth slow down as it gets big, so students
mix building kinds instead of filling their land with one. All numbers are
in `packages/idle/src/content.ts`.

- **Each copy costs more (rising cost).** A city's next building of a kind
  costs the list price × 1.15 for every building of that kind it already
  has, each amount rounded up. A first farm costs 20 coins and 5 wood, a
  second 23 and 6, a third 27 and 7. Removing one brings the price back
  down. The Build tab shows what the next one costs and says "You have 2.
  Each new one costs 15% more." Upgrades keep their usual cost.
- **Too many of one kind make less (diminishing returns).** A city's 4th,
  5th and 6th working building of one kind make 85% of the usual goods; the
  7th and later make 70%. Buildings are counted in build order, and only
  those switched on count. Only goods are cut: what a building takes from
  the river or woods and the pollution it makes stay the same, so a city
  with too many docks or camps empties the commons just as fast. Homes,
  parks and the Town Hall don't slow down. The building's info says why,
  for example "Less output: you have many farms (this is your 4th): −15%",
  and the Build tab warns before the next one would make less, counting the
  same way.
- **Goals pay a reward (milestone rewards).** Reaching a goal pays its
  reward once, added like income (goods only up to storage). The City tab's
  goal list shows the reward. The goal toast and `goal.achieved` give what
  was added, and the toast says when storage was full.

  | Goal           | Reward           |
  | -------------- | ---------------- |
  | First Harvest  | 10 food          |
  | Growing Town   | 15 wood, 10 clay |
  | Bustling City  | 5 copper         |
  | Green Space    | 15 coins         |
  | Master Builder | 40 coins         |
  | Deal Maker     | 20 coins         |
  | Joyful City    | 30 coins         |
  | Clean Machine  | 3 copper         |

- **Upgrade all.** When two or more of a city's buildings of one kind are
  below level 3, the building's info offers "Upgrade all farms" with the
  total cost. It raises every one the city can pay for by one level, lowest
  level first and then oldest first, as one action, logged once as
  `building.upgraded_all` with the count (EVENTS §7.3). The intent lists the
  buildings and the levels the student saw, and only those still at that
  level go up, so two teammates pressing it together pay once. The second is
  told a teammate just did it (`ALREADY_DONE`). It is refused with
  `NOT_FOUND` when the city has none of that kind, `MAX_LEVEL` when all are
  at level 3, and `CANT_AFFORD` when it can't pay for even one.

## Where you build

Where a building goes matters, so students learn zoning: keep homes near
parks and away from pits and mines, and put farms and industry together.
The rules are in `packages/idle/src/zoning.ts` and the numbers in
`content.ts`. Only a city's own buildings count.

- **Next door (adjacency).** Two buildings are next door when they share a
  side (the four cells up, down, left and right, as LC2 counts neighbors for
  the river and woods). Each rule counts at most 2 neighbors:

  | Building                | Next to                 | Effect, per neighbor              |
  | ----------------------- | ----------------------- | --------------------------------- |
  | Houses                  | Park                    | +2 happiness for the city         |
  | Houses                  | Clay Pit or Copper Mine | −3 happiness for the city         |
  | Farm                    | Farm                    | +10% food from that farm          |
  | Clay Pit or Copper Mine | Clay Pit or Copper Mine | −10% pollution from that building |

  Happiness from homes' neighbors shows as "Homes next to parks" and "Homes
  next to pits and mines" and is capped at +10 and −10. Food and pollution
  changes are named effects on the building; they multiply with its level,
  passed policies and diminishing returns. In a block of farms the two
  together leave the 4th to 6th farm at up to 102% of the usual food and the
  7th and later at up to 84%. A paused building still counts as a neighbor,
  for good and for bad.

- **A park nearby (coverage).** A park looks after the homes within 2 steps
  of it, counting along rows and columns (a diamond). Each house with no
  park in reach costs the city 2 happiness, down to −10 ("Homes with no park
  nearby"). Less happiness means less tax, so uncovered homes pay less. The
  game adds no new building for this: parks are the service building.
- **Seeing it.** While placing, the map marks spots that would help (green
  dot) or hurt (orange dot) the buildings next door and draws a blue diamond
  around every park's reach (and around the spot under the pointer when
  placing a park). The hint and the spot picker name each effect, such as
  "+2 happy from Homes next to parks" or "+10% goods for the building next
  door". Less pollution counts as help. The happiness shown is what the city
  would really gain or lose, so a reason already at its cap isn't listed. A
  building's info lists its effects, and a
  selected park shows its ring.
- **Homes or jobs (demand).** The HUD says what the city needs, from its
  people, homes and worker places: "Need more homes" when every home is full,
  "Need more jobs" when 4 or more people have no job (the same line as the
  "People need jobs" happiness reason), "Need more people to fill jobs" when
  there are more worker places than people, and otherwise "Homes and jobs are
  balanced". It is only a summary: it changes nothing by itself.

## The commons, and proof the lesson works

The river (fish) and the two woods (wood, animals) regrow logistically:
fastest at half full, and slowed by pollution from the cities on their banks.
Each has a sustainable yield. Above it, the stock collapses, the buildings
that use it stop, and bordering cities lose happiness.

`packages/idle/src/simulate.test.ts` plays whole games with bot cities and
checks this in CI:

- A greedy class (docks and camps everywhere, never resting them) empties the
  river within about 75 days and starves.
- A sharing class (resting docks when fish run low, building parks) grows
  every city past 15 people and outscores the greedy class.
- Blue City has no woods, so it must buy or trade for wood. That's the
  interdependence LC2's workshop asked for.
- Over a class period (900 ticks: 30 minutes at ×1), every sharing city has
  at least 8 people after the first season, more than 15 by tick 450 and
  keeps growing; the greedy class empties the river inside the first season
  and ends with under half the sharing class's people and a sicker region.
  The test notes each map's numbers at ticks 150, 300, 450 and 900.

All numbers live in `packages/idle/src/content.ts`.

## Layout

```
packages/idle/            Rules: content, economy, reduce(), tick, projections,
                          wire protocol. Pure and deterministic, no I/O.
apps/server/src/sandbox/  Games: REST create/join/export, Socket.IO play,
                          tick timer, research log, saving (store.ts).
apps/server/scripts/      bots.ts: a simulated classroom.
apps/web/src/sandbox/     Play, teacher console, projector, debug, lab; `game/`
                          holds useGame, session, API and game UI.
apps/web/src/world/       The 3D world (React Three Fiber), drawn from the
                          server's projection.
e2e/                      Playwright: real browsers, real server.
```

The server is authoritative, as in `ARCHITECTURE.md`:

1. A client sends `{ clientActionId, intent }` and gets an ack. The server
   validates every message with zod before the engine sees it (ARCH-081):
   anything malformed is rejected as `BAD_REQUEST` and logged as
   `action.invalid` without what was sent; this includes a teacher's roster
   change. Messages over 16 KB close the connection. An error inside the
   engine fails that action with `INTERNAL` instead of stopping the server,
   and the attempt is logged as rejected with `INTERNAL`.
2. Every change broadcasts a full, versioned projection per audience:
   - **Player:** their own city in full, other cities' public faces only.
     A trade's event reaches them without the other city's coins and goods,
     and a trade refused because of what the other city holds doesn't say
     what or which city.
   - **Teacher:** everything, plus the roster.
   - **Projector:** public information only.
3. Retried actions are deduplicated. The client keeps one `clientActionId`
   per action until the server answers, so pressing "Try again" after a
   timeout can't run it twice. The server remembers recent ids across
   restarts.
4. Rejected attempts are logged with their error code, like accepted ones.
   Every event type and payload is in [`EVENTS.md`](EVENTS.md) §7 and checked
   against the zod catalog in `packages/idle/src/catalog.ts` before it is
   kept.

## Screens

| Route                      | Who                             | What                                                                                     |
| -------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------- |
| `/sandbox/join`            | Students                        | Code + name; `/sandbox/join?code=ABCDE` pre-fills the code                               |
| `/sandbox/play/:code`      | Students (also `/sandbox/city`) | 3D city, resource HUD, Build / Market / Trade / City tabs, spot picker, meeting, reports |
| `/sandbox/teach`           | Teacher                         | Create a game: pick the map and 2–5 cities                                               |
| `/sandbox/teach/:code`     | Teacher                         | Join code, guide, start/pause/speed, roster, meeting, events, reflections, downloads     |
| `/sandbox/projector/:code` | Classroom screen                | Whole world, leaderboards, region health, meeting status and results                     |
| `/sandbox/debug/:code`     | Anyone                          | Raw projection and live event log for this device                                        |
| `/sandbox/lab`             | Developers (dev only)           | One click: teacher, projector and 4 students side by side                                |

**Devices.** Every route is blocked on phones: a screen whose short side is
under 600 CSS px gets a friendly message. iPads, Chromebooks and computers
pass. The check uses screen size, not the user agent, because iPad Safari
reports itself as a Mac.

## Saving games

Games are saved to `sandbox_games` (one snapshot per game) and
`sandbox_events` (the append-only research log): Postgres (Neon) when
`DATABASE_URL` is set, otherwise PGlite in `SANDBOX_PGLITE_DIR`
(`./.pglite-sandbox`, relative to where the server starts). Production
needs `DATABASE_URL` or an explicit `SANDBOX_PGLITE_DIR`; without either, the
server exits with a message. Saves happen at most once a second per changed
game and on shutdown, in batches of 1,000 log rows. Each save writes the log
rows first and the game snapshot after them, so a saved game is never ahead
of its log; a game restored after a lost snapshot carries on after the last
logged row (EVT-001). A failed save keeps its rows and retries them on the
next save. A game swept out while its save is still pending keeps its join
code until it saves. A new game never gets the join code of a saved game or
log, swept ones included, so two games' data never share a code; if the
database can't be checked, the code is checked only against games in
memory. On startup, every game touched in the
last 12 hours comes back; a game that was running comes back paused for the
teacher to resume. An ended game comes back as it was, so the teacher can
still read its log and download its data; it doesn't tick and nobody can
join it. Tokens are stored only as SHA-256 hashes. The teacher's log and
downloads read `sandbox_events` 500 rows at a time by `seq`, up to the last
row logged when the request started, and are streamed as they are read, so a
long game's log is never held in memory whole.

Postgres `jsonb` refuses NUL and unpaired UTF-16 surrogates, so text a client
sends (reflections, ids, retry keys) is refused with `BAD_REQUEST` when it
holds a control character (Unicode `Cc`, apart from line breaks and tabs in
a reflection), a format character (`Cf`) or an unpaired surrogate. Student
names are normalised with NFKC, as in the main game, must be 2 to 24
letters, numbers, spaces, `_`, `'` or `-`, and are compared in lower case
after NFKC, so "𝐀𝐧𝐚" and "Ａｎａ" count as "Ana".

The tables are prefixed `sandbox_` and created idempotently, outside the main
game's schema and migrations (ARCH-056, ARCH-091).

## Limits

The sandbox shares the server process with the classroom game, so one
client can't use it all up (`SANDBOX_LIMITS` in `sandbox/index.ts`,
ARCH-097 – ARCH-099):

| Limit                         | Value | Over it              |
| ----------------------------- | ----- | -------------------- |
| New games per IP per minute   | 10    | 429 `TOO_MANY_TRIES` |
| Join requests per IP per min. | 120   | 429 `TOO_MANY_TRIES` |
| Games on the server           | 200   | 503 `SERVER_FULL`    |
| Games one IP holds at once    | 20    | 429 `TOO_MANY_TRIES` |
| Students in one game          | 60    | 409 `GAME_FULL`      |

A school is often one IP address, so the join limit allows several classes
joining at once. Games idle for 12 hours are removed, after saving them,
before the game limits are checked; a game anyone is connected to isn't
idle. Who created a game is kept in memory only, never saved,
so games restored after a restart count against no address.

## Running and testing

```sh
npm run dev                  # web on :5173, server on :3000
```

Then open `/sandbox/lab` and click **Create test class**, or go to `/sandbox/teach` and
create a game for real.

| Check                                               | What it proves                                                                                                                                                                                                                                                        |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                          | Rules and map checks, balance simulations on every map, socket tests with a teacher and 5 students on a real server (sync, privacy, trades, market, meeting, retries, reconnects, roster, tick loop, team attribution), saving and a full server restart, and exports |
| `npm run test:e2e`                                  | Also in CI. Real browsers against the production build: teacher creates, 2 students join, tutorial, build, sync, Town Meeting, season report, reflection, projector; phones blocked, iPads allowed                                                                    |
| `npm run bots -- --create --players 30 --minutes 2` | A full class against a running server (`--url` defaults to `http://localhost:3000`, `--map nashville`): action latency and tick timing                                                                                                                                |

One measured run on a laptop: 30 bots at ×2 speed had acks at p50 1 ms and
p95 13 ms, and ticks arrived every 1001 ms (2 s ÷ 2).

## Limits

- **Teacher identity is a token** saved in the browser that created the game.
  It does not use the main game's teacher accounts.
- **Real devices.** Performance is checked in desktop Chrome and headless
  Chromium only, not on a real Chromebook or iPad.
- **Balance is checked by bots, not children.** It needs a playtest.
