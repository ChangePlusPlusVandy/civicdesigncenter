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
  Fund, Free Trade, Industry Limits), and passed rules change the game for
  everyone. Ending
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
  upgraded, traded, used the market, voted, reflected, paid into civic
  projects or research, opened land, tapped a moment), and a feed like "Ana
  built a Farm". Names reach only teammates and the teacher: other cities and
  the projector see no names, and an event about a city carries a name only
  when the student who caused it is on that city. Other cities get the event
  without the student's id either. The research log stays pseudonymous.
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

## The commons, and proof the lesson works

The river (fish) and the two woods (wood, animals) regrow logistically:
fastest at half full, and slowed by pollution from the cities on their banks.
Each has a sustainable yield. Above it, the stock collapses, the buildings
that use it stop, and bordering cities lose happiness.

`packages/idle/src/simulate.test.ts` plays whole games with bot cities and
checks this in CI:

- A greedy class (docks and camps everywhere, never resting them) empties the
  river in the first season (tick 41 on The Valley, 79 in Nashville) and
  starves.
- A sharing class (resting docks when fish run low, building parks) grows
  every city past 15 people and outscores the greedy class.
- Blue City has no woods, so it must buy or trade for wood. That's the
  interdependence LC2's workshop asked for.

All numbers live in `packages/idle/src/content.ts`.

## Civic projects

Late in a game, cities have more coins than they can spend. Civic projects
are big builds that soak those coins up and leave something lasting. A
city can pay into projects once it has 10 people. It pays a little at a time
from the **Civic** tab; nothing is taken beyond what a project still needs.
When the last of the price is paid, the project is built for good.

| Project               | Who builds it       | Price                         | What it does once built                                                                                  |
| --------------------- | ------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------- |
| Library               | Each city its own   | 200 coins, 30 wood, 20 clay   | Every workplace in that city makes 10% more ("Library +10%")                                             |
| Town Monument         | Each city its own   | 500 coins, 60 clay, 10 copper | +6 happiness in that city, listed as "Town Monument"                                                     |
| Transit Line          | The class, together | 900 coins, 80 wood, 60 clay   | Every city's pollution clears at 8% a day instead of 5%                                                  |
| Water Treatment Plant | The class, together | 800 coins, 40 wood, 100 clay  | The river cleans itself twice as fast (on top of River Protection), and farm runoff no longer reaches it |

- **Shared projects** are one build the whole class pays into, and their
  effect reaches every city, whoever paid. Their prices are for 5 cities
  and scale with the class: a 2-city game pays 2/5, rounded up. Everyone
  sees what share each city paid, so the class can talk about who chipped
  in and who rode free (the commons lesson again).
- **Named effects.** Tapping a workplace lists what changes its output, such
  as "Library +10% goods".
- **Progress** is measured by value: coins, plus goods at the market's base
  prices (food 2, wood 2, clay 3, copper 8).
- **On the map.** Every project has a site on open land outside the fences:
  the shared ones at fixed spots (the water plant beside the river), each
  city's own on the nearest open tiles to its fence. A shared site shows a
  staked plot with a sign from the start. Once paying starts, the site
  shows a foundation; from a third of the price it shows scaffolding and a
  tower crane, with the building rising inside as payments come in; when
  paid, the finished landmark. The crane turns slowly and the finished
  tram glides, but both stay still with reduced motion.
- **A big moment.** When a project is finished, a title card names it and
  what it does: on the projector for shared projects (with a short sting),
  and on students' devices for shared projects and their own city's.
- **The teacher** sees every project's progress and each city's share in a
  "Civic projects" panel on the console.

The balance simulation checks that a sharing class (bots that save for
their next tier-1 or tier-2 research, then keep 200 coins and 40 of each
good back and pay the rest in) finishes both shared projects within 600
ticks (20 minutes at ×1) on every map, after its cities have grown, and that
free riders (the greedy bots) build nothing. One run, studying Green
growth: the Water Treatment Plant was finished at tick 366 on The Valley and
423 in Nashville; the Transit Line at 470 and 536; libraries from tick 417.
Saved games from before projects existed come back with none paid.

All numbers live in `packages/idle/src/projects.ts`.

## Research

Each city studies ideas from the **Civic** tab, one at a time. An idea is
paid for in coins when the study starts and is learned a number of days
later (one day is one tick). Research opens when a city has 8 people.

| Branch         | Tier | Idea              | Cost | Days | What it does                                                                                 |
| -------------- | ---- | ----------------- | ---- | ---- | -------------------------------------------------------------------------------------------- |
| Green growth   | 1    | Clean Kilns       | 60   | 30   | Clay pits and copper mines make 30% less pollution, but 10% less stuff                       |
| Green growth   | 2    | Careful Harvest   | 150  | 45   | Fishing docks, lumber camps and hunting lodges take 40% less from nature, but make 20% less  |
| Green growth   | 3    | Solar Power       | 300  | 60   | Clay pits and copper mines make 40% less pollution, but every workplace makes 10% less stuff |
| Heavy industry | 1    | Steam Engines     | 60   | 30   | Clay pits and copper mines make 25% more, and 25% more pollution                             |
| Heavy industry | 2    | Big Nets and Saws | 150  | 45   | Fishing docks, lumber camps and hunting lodges make 30% more, and take 30% more from nature  |
| Heavy industry | 3    | Factories         | 300  | 60   | Every workplace makes 20% more, but clay pits and copper mines make 50% more pollution       |
| Civic          | 1    | Public Health     | 80   | 30   | +4 happiness, listed as "Public Health"                                                      |
| Civic          | 2    | Night School      | 200  | 45   | Every workplace makes 5% more                                                                |

- **One branch past tier 1.** Within a branch, ideas go in tier order. A
  city may learn tier 1 of both rival branches, but once it studies a tier-2
  idea in Green growth or Heavy industry, the other branch stops at tier 1.
  Civic is open either way. The idea that would close a branch asks for a
  second tap, and names the branch it closes, before the city pays.
- **Effects add up** as named shares: Clean Kilns and Solar Power together
  make kilns 70% cleaner. Tapping a building lists the ideas that change its
  output, its pollution and what it takes from nature. A building never
  makes, pollutes or takes less than nothing.
- **Only clay pits and copper mines pollute**, so an idea that changes
  pollution changes nothing else. No idea changes the runoff of a farm next
  to the river. A riverside city's pollution drifts
  into the river, so industry there hurts the river too.
- **Everyone sees the choices.** Every city's branch, ideas and current
  study are public: students see "What other cities chose", and the teacher
  console has a Research panel.
- **Industry Limits**, a Town Meeting rule: no city may start Heavy
  industry research past tier 1. What a city already learned stays.

The simulation plays the same sharing class twice, once studying each
branch and the same civic ideas, for 600 ticks. Heavy industry makes more, so
it pays for the Water Treatment Plant sooner (tick 356 against 366 on The
Valley, 408 against 423 in Nashville), while Green growth keeps nature
healthier (region health 93 against 77, and 95 against 83). A class that
studies nothing pays for the plant sooner still (tick 296 and 351), because
research costs coins first. Every city learns tier 2 of its branch, and
a class that saves for research reaches tier 3 by tick 450.

All numbers live in `packages/idle/src/research.ts`.

## Land

A city starts with its home land: the town hall, the cells next to it, and
every cell of its fence beside the river or the woods. Every city can use the
nature it shares from the first day, so a class can overfish, see the river
collapse in the first season and repair it. The rest of the fence opens in
two outer fields, in order:

| Field | Which cells                                  | Opens for free at | Or buy it earlier for |
| ----- | -------------------------------------------- | ----------------- | --------------------- |
| 1     | Other cells two or more rows from the hall   | 8 people          | 40 coins              |
| 2     | The rest (two or more columns from the hall) | 14 people         | 120 coins             |

- Where the river or woods take up all of field 2 (Green City and Blue City
  on The Valley, East Nashville in Nashville), the city has only field 1.
- A field opens on the first tick the city has enough people, or at once
  when a student buys it from the top of the **Build** tab. Field 2 can't
  open before field 1.
- A purchase (`buyLand`) names the field the student saw. If that field is
  already open, because a teammate bought it or the city grew, the purchase
  is refused with `NOT_ALLOWED` and costs nothing.
- Building on a locked cell is refused with `LAND_LOCKED` and a message
  saying what opens it. The spot picker and the map's green tiles leave
  locked cells out, because they use the same check.
- On the map, locked cells are greyed out with a padlock on every city, so
  the class can watch towns grow. A student's own locked fields also have a
  tag such as "🔒 8 people or 40 coins".
- Games saved before land unlocking come back with all their land open.

The sharing bots grow into field 1 by tick 150 and field 2 by tick 300
without buying, so the balance above already includes land.

## Moments

Now and then something small happens on a student's own map: a trade cart
passing by (tap to wave it in: +10 coins) or neighbors offering to help with
the harvest (+6 food). Each city gets one every 90 ticks (3 minutes at ×1),
taking turns between the two, and each stays for 20 ticks (40 seconds at
×1). The first comes after tick 30, and cities' moments are spread apart.

- The schedule comes from the tick, so it is the same on every device and
  replays exactly. The server checks a tap (`tapMoment`) against the moment
  showing now; a late, repeated or made-up tap is refused with `NOT_FOUND`.
  One tap per moment for the whole team. Storage still holds at most 150 of a
  good, so a nearly full city gains less, and the log records what it gained.
- A moment shows on the city's home land, on a cell without a building when
  there is one, as a small model with a bobbing marker, and as a button beside
  the map with the time left, so it works with a keyboard or screen reader. A
  screen reader hears each moment once, without the countdown. It is only in that city's players'
  projections: other cities, the teacher and the projector never see it,
  so it is never a race.
- It's never needed. The simulation plays a class that taps every moment
  (32 taps in 600 ticks) against one that taps none: population ends the
  same and the shared projects finish 8 to 12 ticks sooner.

All numbers live in `packages/idle/src/land.ts` and
`packages/idle/src/moments.ts`.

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

| Route                      | Who                             | What                                                                                                 |
| -------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `/sandbox/join`            | Students                        | Code + name; `/sandbox/join?code=ABCDE` pre-fills the code                                           |
| `/sandbox/play/:code`      | Students (also `/sandbox/city`) | 3D city, resource HUD, Build / Market / Trade / Civic / City tabs, spot picker, meeting, reports     |
| `/sandbox/teach`           | Teacher                         | Create a game: pick the map and 2–5 cities                                                           |
| `/sandbox/teach/:code`     | Teacher                         | Join code, guide, start/pause/speed, roster, meeting, events, civic projects, reflections, downloads |
| `/sandbox/projector/:code` | Classroom screen                | Whole world, leaderboards, region health, meeting status and results                                 |
| `/sandbox/debug/:code`     | Anyone                          | Raw projection and live event log for this device                                                    |
| `/sandbox/lab`             | Developers (dev only)           | One click: teacher, projector and 4 students side by side                                            |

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
