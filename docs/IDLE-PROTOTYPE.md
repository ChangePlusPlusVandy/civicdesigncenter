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
  or declines; an open offer lasts 3 minutes of real time at any speed (90
  ticks at ×1, 180 at ×2, 360 at ×4), then expires. The game keeps every
  open offer and each city's 4 most recently closed ones for its Trade tab;
  older offers are only in the research log, so a long game doesn't grow.
- **A class market.** Cities buy and sell goods for coins. Prices rise as
  the market runs low. A buy is priced at the stock it leaves behind and a
  sale at the stock it makes, so buying and selling straight back always
  costs coins. Prices are rounded to half a coin (buys up, sales down, never
  under 1 coin): with the market at its usual 100 food, 10 food cost 25
  coins and sell for 15.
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
  Germantown and The Gulch have no woods: their town hall's woodlot keeps
  them building slowly, but to grow fast they must buy or trade for wood.
  Downtown is a skyline nobody builds on, joined to East Nashville by a
  pedestrian bridge.
- **The Valley:** LC2's original map.

`map.test.ts` checks every map's design rules (land plots that don't overlap,
a river shared by 3+ cities, someone without woods, reachable deposits), and
the balance simulation runs on each map. Adding a city means adding a map
spec in `packages/idle/src/map.ts`.

**Terrain.** The 3D ground is shaped by seeded simplex noise
(`apps/web/src/world/noise.ts`, `terrainField.ts`), seeded from the map id,
so every device draws the same landscape. The terrain never changes a
cell:

| Rule           | Value                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Flat ground    | Every plot and the skyline sit at the tile tops (y = 0), so buildings, fences and markers stand where they did.                      |
| Water and land | Every water cell's centre lies under the water's surface and every land cell's centre above it; shorelines wander under half a cell. |
| Relief         | Hills rise at most 0.11 world units, highest in the woods, and dip at most 0.09 (0.15 at the island's rim).                          |
| Decoration     | Grass tufts, shrubs and stones (`terrainScatter.ts`) grow only on grass and woods; woods get no extra trees and plots only tufts.    |
| Built cells    | Tufts grow on a plot cell only while the scene knows it holds no building, and clear when something is built there.                  |
| Caps           | 520 tufts, 90 shrubs, 60 stones; 220, 36 and 28 on a device with 4 or fewer CPU cores or a short screen side under 720 px.           |
| Water          | Ripples move on the GPU at a frame-rate-independent pace and hold still with reduced motion.                                         |
| Picking        | A tap selects the cell drawn under it, picked on the flat tile-top plane (the water's surface for water cells).                      |

`terrainField.test.ts` checks the flat ground, water and land, decoration and built-cell rules on every map. Each kind of
decoration is one instanced draw call, and the ground is one mesh built
once per map.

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
- **Day and night.** The light follows a slow day and night from the game's
  day counter: one cycle every 75 days (2.5 minutes at ×1), so about two a
  season, and every device on the same day shows the same light. By day the
  sun swings about 25° east to west; at night the light turns to a soft
  moonlight that keeps every tile and label readable. Lit windows can glow
  at night from one shared value (`nightGlow` in `world/daylight.ts`). With
  reduced motion the map stays in daylight.
- **Weather for surprise events.** A drought warms the light and the haze
  while it lasts. A flood brings rain and a greyer, dimmer light for about
  14 s. These are looks only and change no rule. With reduced motion no
  rain falls.
- **A small shake for upgrades.** When the student's city finishes an
  upgrade, the view gives a short shake that fades in about 0.6 s (not with
  reduced motion).
- **A first-day tutorial**: six hands-on steps (their land, supplies, build a
  farm, build houses, the City tab, sharing the river). Action steps finish
  when the city really does them, the control to use pulses (with reduced
  motion it keeps a still ring), and it can be skipped. While a step points
  at the Build list or the tabs, building something keeps the panel on the
  Build list instead of opening the new building's details, so the next
  step's control is in view.
- **Unlock cards.** After the first-day tutorial, the first time each of the
  game's systems reaches a student's city, a short card says what it is, why
  it matters for the city and the river and woods every city shares, and one
  thing to try, with a button that goes there. Each card shows once per
  student: the cards a student has seen are kept on that device per game and
  player, like the tutorial's step. They are worked out only from the
  student's own projection (`apps/web/src/sandbox/game/unlocks.ts`), never
  show during the tutorial, while placing a building or outside play, and
  come one at a time in this order:

  | Card                | Shows when                                                                                                      | Button                                       |
  | ------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
  | Moments             | A moment is showing on the city's map                                                                           | Taps the moment                              |
  | Where you build     | A building first gets an effect from a neighbor, or a house has no park in reach                                | Opens that building's details                |
  | City policies       | The city has a fishing dock, clay pit or copper mine, or 6 buildings; it suggests a policy no class rule covers | City tab, at the policies                    |
  | Where it comes from | A building first makes less because the city has many of its kind, or a store is full                           | Opens that good's "Where does it come from?" |
  | Land                | The first outer field is open                                                                                   | Build tab, at the land                       |
  | Research            | The city has 8 people                                                                                           | Civic tab, at Research                       |
  | Civic projects      | The city has 10 people                                                                                          | Civic tab, at the projects                   |

  The card sits in the column of cards over the map, so it covers no other
  control, and takes the advisor's place while it shows unless the advisor
  has a problem to report. It drops in with a transform only and stays
  still with reduced motion, and its button, "Got it" and its close button
  are at least 44 px. A moment's card goes when the moment does and comes back with
  the next one if it wasn't answered.

- **Buildings land with a puff of dust.** A new building pops up with a
  ring of dust that spreads out and fades in under a second (not with
  reduced motion).
- **"Where does it come from?"** Every number in the city strip (coins,
  goods, people, happiness, pollution) is a button. Tapping it, or pressing
  Enter or Space on it, opens a small panel under the strip with what adds to
  it and what takes from it each day: buildings grouped by kind with counts,
  their terrain bonus and any passed rule or event in the rules' own words,
  buildings that aren't working and why, food eaten, taxes, what clears
  pollution and the runoff farms send into the river, every happiness reason,
  and how soon someone moves in or leaves. Escape, the close button or a tap
  outside closes it; it works by touch, keyboard and screen reader, and fits
  beside the side panel on a 768 px wide iPad. Its numbers come from
  `forecastDay` in `packages/idle/src/tick.ts`, which runs the tick's own
  code for every city in the tick's order, so they always add up to what the
  next day really does (`forecast.test.ts` checks this on every map). The
  strip's small per-day numbers are the same forecast, so a new building
  counts at once and a full store shows no gain. Every other change is named
  too, with how many of a group it touches when not all: diminishing returns
  and neighbors ("Less output: you have many farms (this is your 4th):
  −15%", "Farm next door shares tools: +10%"), the city's own policies (a
  tax rate on the taxes line, each policy's daily cost as its own line, and
  their output, pollution and catch changes), a finished Library, research,
  a goal reward paid that day, the Transit Line's faster clearing and the
  Water Treatment Plant's stopped runoff. Homes-and-parks coverage, the
  Monument, Public Health and policy happiness are happiness reasons. Land
  holds no coins or goods, so it has no line. `forecast.test.ts` also checks
  the sums with all of these on at once.
- **An advisor** suggests the single most useful next step ("Start with food:
  a Farm feeds your people"), with a button that does it. Problems come first
  (hunger, full homes, no workers, pollution, a used-up river); ideas can be
  dismissed. Its hints use the other systems when they would help, and only
  name a policy, idea or project that would do something now:
  - The river bordering the city is under 40% of its fish and the city runs a
    fishing dock: try Fishing limits (unless it's on or a class rule covers
    it), or pay into the Water Treatment Plant when the river's pollution is
    8 or more (enough to slow the fish growing back), the plant isn't built
    and the city has 10 people; otherwise rest a dock.
  - A woods bordering the city is under 40% of its wood or animals and the
    city runs a camp or lodge: study Careful Harvest when the city can start
    it and pay for it, otherwise rest a camp or lodge.
  - Pollution of 8 or more with running clay pits or copper mines: the
    Renewable subsidy, or Clean Kilns research, before a park.
  - Happiness under 40 with High taxes on: says they take 8.
  - Ideas: a park for houses a park doesn't reach, keeping pits and mines
    away from homes, research once it is open and nothing is being studied,
    buying the next field when no house or farm fits on the open land, and
    the Water Treatment Plant when the river's pollution is 8 or more.
- **A town garden and woodlot.** The town hall grows 0.5 food and 0.2 wood
  a day, so a new city feeds its first people and keeps building slowly
  while students learn, but it needs farms to grow, and lumber camps, the
  market or trades to build fast. The "Where does it come from?" panel calls
  them "Town Hall garden" and "Town Hall woodlot".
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
- **Keyboard.** The 3D map takes pointer input; Q and E turn it and Escape
  cancels. The Build tab's spot picker is the keyboard path for placing a
  building (REQ-106): one button per spot on the city's plot, and a spot that
  can't take the building is disabled with the reason in its label. Placing
  a building from the panel opens its details with focus on their title;
  closing them moves focus to the building's row in **Your buildings**, or to
  the list's heading if the building is gone. Below the building list,
  **Your buildings** is the keyboard path to an existing building: one row
  per building with its name, level, state (working, stopped, needs workers)
  and spot. The list is one Tab stop; the arrow keys
  move between rows and Home and End jump to the ends. A focused row outlines
  its building on the map. A row opens the same details as tapping the
  building (upgrade, start or stop, remove) and moves focus to their title;
  closing them returns focus to the row, or to the row now in its place if the
  building was removed. Rows are at least 44 px tall.

### Life on the map

The map's life is drawn from the projection only; it adds no rules and
changes no numbers (`apps/web/src/world/WorldLife.tsx`).

| What                    | Follows                                 | Mapping                                                                                                                                                             |
| ----------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Citizens in the streets | A city's population                     | One walker per 3 people, rounded up, at most 12 per city (5 on low-end devices).                                                                                    |
| Where citizens go       | A city's buildings and their status     | Each walker has a home (Houses or the Town Hall) and a job (a workplace that ran on the last tick), and walks home → work → home, sometimes via a Park or the hall. |
| Goods carts             | Each building's output on the last tick | A cart in the colour of its main good goes to the Town Hall every 7 s ÷ goods made, between 3 s and 20 s; at most 6 carts per city (3 on low-end devices).          |
| Worn footpaths          | A city's buildings                      | Street segments on the shortest walks between every pair of visited buildings darken; segments used by under a quarter of the busiest one's walks show none.        |
| Birds over each woods   | The woods' health                       | 18 birds at 100 % health (4 on low-end devices), in proportion below that, none once it has collapsed.                                                              |

- **Streets.** Citizens and carts walk on a half-tile lattice over their
  plot: tile edges and corners are streets, an empty tile's centre is open
  ground, and a tile with a building, river or woods is not walkable. The
  plot's outer edge, where the fence is, is left out (`paths.ts`).
- **Low-end devices** are those with 4 or fewer CPU cores or a screen whose
  short side is under 700 px.
- **Reduced motion.** No birds or carts; citizens stand still at their
  homes. Worn footpaths still show.
- **Delta time.** Every movement is scaled by the frame's duration, so it
  runs at the same speed at any frame rate; a frame longer than 0.1 s counts
  as 0.1 s.

### The sound of the place

The student map and the projector play a quiet synthesized soundscape (no
audio files) under the sound effects (`apps/web/src/world/ambience.ts`).

- It starts only after a click or key press on the page, follows the
  page's mute button and the device's stored mute, and pauses while the tab
  is hidden. The projector has its own mute button, which also mutes its
  stings.
- Each sound is placed on the map and pans and fades with the camera: full
  volume at the centre of the view, a third at its edge.
- Zoomed in (a view under 8 tiles wide), the near sounds play: water by the
  river, birds over each woods (in proportion to its health) and over
  parks, machinery at Clay Pits, Copper Mines and Lumber Camps that ran on
  the last tick, and hammering for 10 s where a building was just put up.
  Zoomed out (a view over 24 tiles wide), they fade to a fifth and wind and
  a low hum of the towns take over; the hum grows with everyone on the map,
  full at 100 people. Between the two, they cross-fade.
- **Music bed.** A soft pad follows the viewer's city on the student map and
  the average of all cities on the projector:

  | Population | Voices              |
  | ---------- | ------------------- |
  | 0–7        | Drone and fifth     |
  | 8–14       | Adds a third        |
  | 15–24      | Adds an octave      |
  | 25 or more | Adds a high shimmer |

  Below the happiness people need to move in (`GROWTH_MIN_HAPPINESS`), the
  third turns minor. The pad's filter opens as the population grows, fully
  open at 30.

## How the map draws

The map picks a render tier once, when it opens, from what the browser
reports (`world/quality.ts`):

| Tier   | Who gets it                                                                                   | Looks                                                                                  |
| ------ | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Low    | 4 cores or fewer, 4 GB or less, a screen under 800 CSS px on its short side, or save-data on  | Pixel ratio 1, 1024 px soft shadows, no post-processing                                |
| Medium | Everything else                                                                               | Pixel ratio up to 1.25, 2048 px shadows, ambient occlusion, vignette                   |
| High   | 8 cores or more and 8 GB (if reported), under 3× density; a medium device with reduced motion | Pixel ratio up to 2, 4096 px shadows, finer ambient occlusion, bloom on glowing things |

- Every tier uses ACES filmic tone mapping, a sky-and-ground light with a
  weak bounce light for soft fill, and a distance haze that fades the far
  edge into the sky colour. The haze and the colour behind the map follow
  the season, the time of day and the weather.
- Medium and high download the post-processing code (about 93 KB gzipped)
  only when the map opens; low never does. The map never uses chromatic
  aberration, motion blur or depth of field, which blur small text and
  tiles on a projector.
- **iPads.** iPadOS Safari reports its cores and no memory, so a recent
  full-size iPad (8 cores, 810 CSS px or more) gets high at pixel ratio 2;
  an older iPad (4 cores) or an iPad mini (744 px) gets low.
- If the map can't draw 24 frames a second after the first 5 s, it drops
  one tier at a time (high to medium to low).
- **Ambient redraws are capped.** With motion allowed, the map draws 30
  frames a second while only its ambient life moves (birds, walkers, carts,
  smoke, water, the light), and every frame during a camera shot, drag,
  pinch or shake. With reduced motion it draws only when something changes.
  Measured on the play page at 810×1080, pixel ratio 2, in headless
  Chromium: with the GPU (high tier) frames drawn went from 60 to 30 a
  second, with the main thread busy 12% of the time instead of 14%; with
  software WebGL (stepped down to low), the main thread went from always
  busy to 82% busy, and page responsiveness from 30 to 43 animation frames
  a second.
- **Still parts are merged.** Each city's fence and the parts of its
  buildings that don't move are drawn as a few merged meshes, one per look
  (finish and shadow flags), with each part's colour stored per vertex
  (`world/StaticBatch.tsx`, `world/batch.ts`). The landmarks, project sites,
  locked fields' padlocks, coverage marks, placement cells and the selected
  tile's frame are merged the same way. A city is merged again only when
  what it draws changes (a new building, a level, a colour). Anything that
  moves (spinning blades, bobbing boats, flags, flames, a building popping
  up, the tram, the crane's jib) is marked `userData.live` and drawn on its
  own. Each farm's crop rows are one instanced mesh, and every city's
  fence-walkers are two (bodies and heads). Taps still reach the original
  parts, which stay in the scene, hidden.
- Where two cities' fences meet, each city's fence sits 0.0001 higher than
  the next city's, so the same colour always shows on the shared line.
- The floating labels (city names, badges, field tags) are moved only on
  frames where the camera, the canvas size or the labels changed.
- Measured on the play page of a paused 5-city Nashville game with 20
  buildings, the student's own city in view, pixel ratio 2, in headless
  Chromium with the GPU; draw calls per frame from `renderer.info`, summed
  over every render pass:

  | View     | Tier | Draw calls before | Draw calls after |
  | -------- | ---- | ----------------- | ---------------- |
  | 1080×810 | High | 330               | 126              |
  | 810×1080 | High | 236               | 106              |
  | 1080×810 | Low  | 307               | 103              |
  | 810×1080 | Low  | 213               | 83               |

  With the CPU slowed 4× (high tier), the main thread went from 17% to 15%
  busy at 1080×810 and from 17% to 13% at 810×1080, and each frame's
  `render()` call from 4.0 to 2.7 ms and from 3.6 to 2.5 ms. Both builds held
  60 animation frames a second. Screenshots of both builds at both sizes
  differ in under 0.04% of pixels: the shared fence line and scattered
  single pixels along edges.

- `?quality=low`, `?quality=medium` or `?quality=high` in the address forces
  a tier, to test a device's look or to lighten a slow projector.
- Camera moves, the light's fades and the shake use the frame time, so they
  take the same time at any frame rate.

## The Town Crier

A local news feed, written by the game from what just happened
(`packages/idle/src/news.ts`). Each story is a short headline, one or two
sentences on why it happened, and sometimes a resident's reaction, such as:

> **Germantown fishers say the Cumberland River smells worse this week**
> Smoke from riverside towns drifts into the water, most of all from The
> Gulch (pollution 14). Dirty water makes fish grow back more slowly.

- **What makes the news.** The game starting; Town Meeting results with the
  tally; drought, festival and flood; the river or a woods collapsing or
  recovering; fish, trees or animals falling under 50% and 25% of what the
  commons holds, or back over 50%; region health falling under 50% or 25%,
  or back over 50%; the river's pollution passing 10 or 20, or falling under
  5; a city's pollution passing 10 or 20, or falling under 5; a city's
  happiness falling under 40; goals; a fishing dock, lumber camp or hunting
  lodge being built (with how much everyone now takes from that commons
  against the most it can regrow) and copper mines; a city stopping one of
  those to rest the commons; a city's 3rd, 5th and 10th trade; a civic
  project finishing (with what it does); a city starting a research idea
  (with its path and trade-off); and a city turning one of its own policies
  on or off. Projects, research and city policies are public: every
  audience's projection shows them.
- **True, with the cause.** Every number in a story is read from the game
  at that moment: how many docks are fishing, how many fish a day they take,
  how many the river can regrow at best, which buildings make a city's
  smoke, the biggest reason a city is unhappy. A story whose real cause
  can't be told publicly isn't written: a city unhappy mostly from hunger
  gets no story, since that would tell other cities what it holds.
- **Public facts only, no names.** Stories use only what the projector may
  show: city names, buildings, people, happiness, pollution, the river and
  woods, events and meeting results. Never coins, goods, trade offers or a
  trade partner, and never students' names. Residents are quoted by role
  ("a Germantown fisher"), never by name. Every audience gets the same feed
  in its projection.
- **Varied, and the same on every replay.** Each kind of story has a few
  wordings; which one runs is picked by a hash of the day and the story,
  never by chance, so a replayed game writes the same feed.
- **Limited.** At most 3 stories per action or tick (the most important
  first: meetings, then the game starting, events, collapses, region health,
  projects, goals, the commons, the river, pollution, happiness, research,
  city policies, resting, building, trades). The same story waits 90 days
  before it can run again, even once it has dropped off the feed: the game
  keeps the newest 30 stories and, apart from them, the day each story last
  ran until its wait is over (`newsKeys`).
- **On screen.** Students see a one-line strip at the bottom of the map
  with the newest headline; tapping it opens the 6 newest stories. The
  projector shows a large ticker that steps through the 5 newest stories
  every 8 s, with a pause button. With reduced motion nothing moves: the
  strip only changes text, and the projector shows a still list of the 3
  newest. Screen readers hear new stories through a polite live region, at
  most one every 15 s (the newest, if several arrived), and not the backlog
  when the page opens.
- Stories aren't logged: they are written from events that are logged and
  from the state, and kept in the game state.

## City policies

Besides the Town Meeting's class-wide rules, each city's team can pull its
own levers in the City tab (`packages/idle/src/policies.ts`, numbers in
`CITY_POLICY_NUMBERS`). Each is a toggle that any student on the city can
flip while the game runs.

| Policy            | Effect                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| Renewable subsidy | Clay pits and copper mines make 40% less pollution. Costs 0.25 coins a day for each running clay pit or copper mine |
| Quiet nights      | +5 happiness. Clay pits and copper mines make 40% less                                                              |
| Fishing limits    | The city's fishing docks catch 50% less food and take 50% fewer fish from the river                                 |
| Low taxes         | Taxes bring in 40% fewer coins. +6 happiness                                                                        |
| High taxes        | Taxes bring in 40% more coins. −8 happiness                                                                         |

- **Named effects.** Every effect is a named part, never a hidden formula:
  happiness lists "Quiet nights +5", "Low taxes +6" or "High taxes −8"
  beside its other reasons, and the coins-per-day line includes the tax
  change and the subsidy's cost.
- **Low and high taxes** can't both be on: turning one on turns the other
  off.
- **The subsidy has to be paid.** On a day the city has fewer coins than
  the bill, it isn't charged and does nothing.
- **Town Meeting rules come first.** Where a passed class rule changes the
  same thing on the same buildings as a city policy, the class rule applies
  and that part of the city policy does nothing. A city policy never stacks
  with, weakens or undoes a class rule:
  - River Protection covers Fishing limits completely.
  - The Clean Air Act covers the Renewable subsidy completely, and the
    subsidy costs nothing while it is covered.
  - The Clean Air Act covers Quiet nights' output cut, but Quiet nights
    still adds its happiness.
  - Taxes overlap no class rule.

  The City tab says when a policy is covered, and by which rule.

- **Public.** Every city's policies are in its public face, so other cities
  and the projector see them. The projector lists them under each city,
  beside its research path.
- **Logged.** Each change is a `setCityPolicy` intent and a
  `city.policy_changed` event (EVENTS §7.3). When turning on one tax policy
  turns off the other, each change is its own event. Teammates see "turned
  on Fishing limits" in the team feed.

**Balance.** `simulate.test.ts` plays games with every city using the same
policy, with every other system on (rising costs, land, research, civic
projects). It measures at tick 300, before the sharing bots start paying
their spare coins into civic projects, which would hide what a policy does
to coins; the greedy river is followed for a whole class period (900
ticks):

- Fishing limits keep a greedy class's river going until tick 429 instead
  of 213 on The Valley, and 394 instead of 184 on Nashville (the test asks
  for 1.8 times as long).
- A renewable subsidy brings a sharing class's average pollution from 0.12
  to 0 and the river's pollution from 3.7 to 2.7 on The Valley, for about
  20% fewer coins and a score about 8% lower (the test asks for at least
  80% of the plain score).
- High taxes bring in 1.9 (The Valley) and 1.8 (Nashville) times the coins
  of low taxes over the 300 ticks, and 6 to 7 less happiness (the test asks
  for 1.5 times and more than 5). The test counts the coins the days bring
  in (taxes less policy costs, plus goal rewards), not the coins in hand,
  because what a city has spent by tick 300 depends on when it could pay
  for research and wood; in hand, high taxes have 1.75 and 1.4 times the
  coins.
- Quiet nights make sharing cities 6 to 7 happier. The bots use few mines,
  so the output cut barely costs them. A city that depends on copper would
  pay more.

These are the numbers after the playtest balance pass (§Balance targets).
Before it they were 505 against 263 and 479 against 245 days of river; 0.2
to 0 pollution, 4.5 to 1.9 river pollution, 30% fewer coins and a 15% lower
score for the subsidy; 2.2 to 3.4 times the coins in hand and 6 to 11 less
happiness for high taxes; 5 to 8 happier with quiet nights.

Before the sandbox's other systems were joined, the same checks ran over
450 ticks and found 199 against 40 days of river, 10% fewer coins for the
subsidy, and 14 to 16 happiness between the tax policies; the thresholds
were 2.5 times, 85% and 10.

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
  once at the start. The projector's mute button silences the stings and its
  soundscape.
- **A finale.** When the game ends, the projector's camera pulls back over the
  whole region and orbits slowly, and the projector plays the story of the
  valley (below). When the teacher goes back to the map, a closing card shows
  how many seasons the class played and who led each leaderboard (every city
  tied for first is named; a board where nobody scored, such as no trades at
  all, is left out). With reduced motion the camera and card stay still.
- **Roster controls.** Beside each student's name the teacher can move them
  to another city, rename them or remove them, and a **Lock game** button
  stops anyone new joining (403 `ROOM_LOCKED`: the student is told the
  teacher locked the game; ARCH-100). Students already in a locked game can
  still reconnect. Renaming opens a dialog with the current name; a new name
  follows the same rules as a name typed to join, and the server's reason
  for refusing one shows under the field. A finished game can't be locked
  or unlocked.
- **Class data downloads**: student activity and reflections (with
  names, for the teacher's own records), city trends, the event log
  (pseudonymous, for research), or everything as JSON. The event log keeps
  each reflection's text (EVT-008), and the JSON download holds the roster,
  with names, beside the log. CSVs defuse text a spreadsheet would run as a
  formula.

## The story of our valley

When the game ends, the class looks back at what happened to the river and
woods it shared, together, on the projector (`sandbox/game/DebriefShow.tsx`).

**The history.** The game keeps a compact story of the whole game in its
state (`story`, `packages/idle/src/story.ts`), separate from the short
trend charts:

| What        | Kept                                                                                                                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Samples     | One every 10 days from the game's creation, and one when it ends: the season, region health, the river's fish and pollution, trees and animals in both woods together, and each city's people, happiness and pollution |
| Their limit | 120. Past it every other sample is dropped and the gap doubles, so a game of any length keeps the start, the end and an even spread between                                                                            |
| Moments     | Each Town Meeting's result with its tally, each civic project finished, each collapse and recovery (with how many running buildings were taking from that commons, by city), and each drought, festival and flood      |
| Their limit | 40. A commons that keeps emptying and refilling makes repeat collapses and recoveries; those go first (each commons' first collapse stays), then the oldest                                                            |

The story is written from the events and the state on every accepted
action, like the Town Crier, so it adds no event types and replays exactly.
Games saved before it existed start it when they are loaded. Everything in
it is public, and projections carry it only once the game has ended (the
same for every audience), so the running game's updates stay small.

**On the projector.** Ending the game starts the debrief at once. The map
takes the whole screen and the camera keeps its slow orbit while short
chapters play (`DEBRIEF_CHAPTERS` in `world/cinematic.ts`, 41 s in all):

| Chapter      | Seconds | Shows                                                                                                                         | Camera                                 |
| ------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Title        | 5       | "The story of our valley", the seasons and days played, and the question of what happened to the commons                      | The whole region                       |
| The chart    | 10      | The commons over time, its lines drawing in from the left and each moment appearing as they reach it                          | The whole region                       |
| The river    | 6       | Fish and pollution at the start and end, when it first collapsed and with how many docks, how often, and whether it came back | Over the river                         |
| The woods    | 6       | Trees and animals in both woods at the start and end, and their collapses                                                     | Over the woods that collapsed, or West |
| Who paid in  | 7       | Each shared project's share paid by each city, and who paid nothing                                                           | The whole region                       |
| Then and now | 7       | Region health, fish, trees, river pollution and people at the start and end                                                   | The whole region                       |

Then it holds on a summary with all of it on one screen: the chart, then and
now, 3 or 4 questions for the class and who paid in. A **Skip to the
summary** button skips ahead and **Play the story again** replays it on that
screen. A projector opened after the debrief started, and one with reduced
motion, shows the summary at once with the camera still: the same content,
no movement. Text is sized from the screen's width (16 px at 1366 px wide,
23 px at 1920), and on an upright screen the summary's parts stack and
scroll.

**The chart** puts fish (against what the river holds), the woods (trees
and animals against what they hold) and region health on one 0–100% axis,
with seasons as bands and each line named at its end with where it
finished. Its colours (blue, teal and orange) were checked together for
colour-blind readers and against the white card, and every line is named, so
colour is never the only cue. Above it, up to 7 moments are marked, the
most telling first: a commons' first collapse (with how many times it
collapsed), its coming back for good, shared projects built, votes, then
events. A label that would cover another is left off; a hidden table and
list give screen readers the numbers and every moment. On the teacher's
console, pointing at the chart shows the day's values.

**Questions for the class** come from what happened (`debriefPrompts`), in
this order, so a quiet game still gets 3:

1. The commons: the first collapse and how many buildings were working it
   ("The river collapsed in season 2 with 6 fishing docks working it. What
   rule could have prevented it?"), else how low the fish fell, else that
   it stayed healthy.
2. The votes: a rule voted down that never passed, the most important to
   the commons first, with its tally; else the rules passed; else that none
   did.
3. Who paid in: cities that paid nothing toward a finished shared project,
   one city paying 40% or more, or everyone chipping in; a project started
   but never finished; or no project at all.
4. If any: a commons that came back for good, a drought or flood, or how
   region health changed.

The debrief ranks nobody: it names cities only for what they paid into
shared projects, which every audience already sees.

**For the teacher.** Once the game has ended the console opens with a
**Debrief** panel: the same chart, then and now, questions and payments, a
button to play the story on the projector again, and **Back to the map**,
which hides it there and brings back the finale card. Both are a
`showDebrief` intent, logged as `teacher.debrief_shown` (EVENTS §7.3); a
student or a game still running is refused. The Town Meeting panel then says
there are no more meetings instead of offering rules to pick.

**On students' devices** the game-over card becomes a recap of their own
city: region health at the start and end, how many people their city grew
to and its happiness, its research path, its policies at the end, the
projects it paid into (with its share of each shared one) and its
buildings, tied to the class's story where it can be ("When the river
collapsed in season 2, 2 of the 6 fishing docks working it were yours."),
and a pointer to the projector. The leaderboards fold under it.

## How the map shows the city

The map draws each city's numbers, so students can see what their choices did
and find the number behind it in the panels. Every cue reads only numbers the
rules already compute; `apps/web/src/world/storyCues.ts` holds each mapping
and its thresholds, and `storyCues.test.ts` checks them.

| What the map shows                                                                   | Number behind it                       | When                                                                      |
| ------------------------------------------------------------------------------------ | -------------------------------------- | ------------------------------------------------------------------------- |
| Smoke from a kiln, mine or lumber camp                                               | The building runs with its workers     | Status `ok`; none when stopped or short of workers                        |
| Bigger, darker, taller industry smoke; smog clouds and a grey-brown haze on the city | Pollution                              | Above 8 (the advisor's warning), thickest at 40 (the −40 happiness cap)   |
| Soot darkening walls and roofs                                                       | Pollution                              | Half above 8, full from 24                                                |
| Chimney smoke from homes                                                             | People                                 | One chimney per occupied cottage; homes fill in the order they were built |
| Washing hung out beside houses                                                       | People against homes ("Crowded homes") | People ≥ homes                                                            |
| Lit windows                                                                          | Happiness                              | A share of occupied homes' windows equal to happiness ÷ 100               |
| Greyer colours                                                                       | Happiness                              | Half below 40 (people stop moving in), full below 25 (🙁)                 |
| Boarded-up windows on about half the dark ones                                       | Happiness                              | Below 25                                                                  |
| Flower boxes, door awnings and café tables on the square                             | Happiness and pollution                | Happiness ≥ 75 (😄) and pollution 8 or less                               |
| Timber-framed cottages, then brick, then stone with wide glass and metal roofs       | A home's level (its ★)                 | Levels 1, 2 and 3                                                         |
| A `💨 pollutes` mark on a building's badge                                           | The building makes pollution and runs  | Clay pits and copper mines with status `ok`                               |

- **Hints by the city's name.** Each visible cue that comes from pollution,
  happiness or full homes adds one line above the city's name tag, such as
  "💨 Smog and soot: high pollution" or "🧺 Washing out: homes are full".
  `MapTag` takes them as `hints`; `WorldCanvas` passes `cityStory(city).hints`
  once wired (follow-up: `WorldCanvas.tsx` is outside this change).
- **Windows in the season's light.** Lit windows glow brighter in the golden
  and cool seasons and fade with the light over about 2.4 s (at once with
  reduced motion). `Settlements` takes the season as `season`; until
  `WorldCanvas` passes it, windows keep the first season's glow.
- **Looks, not rules.** Each building gets one of 4 small colour variants from
  its ID, so every device draws the same city. Materials have a roughness and
  metalness per surface (plaster, brick, tile, wood, glass, metal), and the
  style stays low-poly.
- **Reduced motion and weak devices.** With reduced motion the smoke and smog
  hold still. Each city draws its smoke in one instanced mesh of at most 56
  puffs (24 on devices with 4 or fewer CPU cores) plus at most 8 smog clouds
  (4 on those devices).

## Growing a city

These rules make a city's growth slow down as it gets big, so students
mix building kinds instead of filling their land with one. All numbers are
in `packages/idle/src/content.ts`.

- **Each copy costs more (rising cost).** A city's next building of a kind
  costs the list price × 1.15 for every building of that kind it already
  has, each amount rounded up. A first farm costs 20 coins and 5 wood, a
  second 23 and 6, a third 27 and 7. Removing one brings the price back
  down. The Build tab shows what the next one costs and says "You have 2.
  Each new one costs 15% more." Upgrades keep their usual cost: level 2
  costs 1.5 times the building's list price and 2 copper, level 3 costs 2.5
  times and 8 copper.
- **Too many of one kind make less (diminishing returns).** A city's 4th,
  5th and 6th working building of one kind make 85% of the usual goods; the
  7th and later make 70%. Buildings are counted in build order, and only
  those switched on count. Only goods are cut: what a building takes from
  the river or woods and the pollution it makes stay the same, so a city
  with too many docks or camps empties the commons just as fast. Homes,
  parks and the Town Hall don't slow down. The building's info says why,
  for example "Less output: you have many farms (this is your 4th): −15%",
  and the Build tab warns before the next one would make less.
- **Goals pay a reward (milestone rewards).** Reaching a goal pays its
  reward once, added like income (goods only up to storage). The goal
  toast shows what was paid, and the City tab's goal list shows the full
  reward. `goal.achieved` logs what was paid, which is less than the reward
  when storage is nearly full.

  | Goal           | Reward                     |
  | -------------- | -------------------------- |
  | First Harvest  | 10 food                    |
  | Growing Town   | 15 wood, 10 clay, 3 copper |
  | Bustling City  | 5 copper                   |
  | Green Space    | 15 coins                   |
  | Master Builder | 40 coins                   |
  | Deal Maker     | 20 coins                   |
  | Joyful City    | 30 coins                   |
  | Clean Machine  | 3 copper                   |

- **Upgrade all.** When two or more of a city's buildings of one kind are
  below level 3, the building's info offers "Upgrade all farms" with the
  total cost. It raises every one the city can pay for by one level, lowest
  level first and then oldest first, as one action, logged once as
  `building.upgraded_all` with the count (EVENTS §7.3). It is refused with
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
  passed policies and diminishing returns.

- **A park nearby (coverage).** A park looks after the homes within 2 steps
  of it, counting along rows and columns (a diamond). Each house with no
  park in reach costs the city 2 happiness, down to −10 ("Homes with no park
  nearby"). Less happiness means less tax, so uncovered homes pay less. The
  game adds no new building for this: parks are the service building.
- **Seeing it.** While placing, the map marks spots that would help (green
  dot) or hurt (orange dot) the buildings next door and draws a blue diamond
  around every park's reach (and around the spot under the pointer when
  placing a park). The hint and the spot picker name each effect, such as
  "+2 happy from Park next door". A building's info lists its effects, and a
  selected park shows its ring.
- **Homes or jobs (demand).** The HUD says what the city needs, from its
  people, homes and worker places, naming the cause and its number: "Homes are
  full" when every home is full, "N people have no job" when 4 or more people
  have no job (the same line as the "People need jobs" happiness reason), "N
  jobs have no worker" when there are more worker places than people, and
  otherwise "Homes and jobs are balanced". Two can show at once, such as
  "Homes are full · 9 people have no job". It is only a summary: it changes
  nothing by itself. The "People need jobs" happiness reason costs 5 at 4
  people without a job and 1 more for each one past that, down to −10 at 9
  or more (`JOBLESS_PENALTY`).

## The commons, and proof the lesson works

The river (fish) and the two woods (wood, animals) regrow logistically:
fastest at half full, and slowed by pollution from the cities on their banks.
Each has a sustainable yield. Above it, the stock collapses, the buildings
that use it stop, and bordering cities lose happiness.

`packages/idle/src/simulate.test.ts` plays whole games with bot cities and
checks this in CI:

- A greedy class (docks and camps everywhere, never resting them, buying
  land when it runs out of spots) empties the river by about tick 185 to
  215 and starves.
- A sharing class (resting docks when fish run low, building parks) grows
  every city past 15 people and outscores the greedy class.
- Blue City has no woods, so beyond its town hall's woodlot it must buy or
  trade for wood. That's the interdependence LC2's workshop asked for.
- Over a class period (900 ticks: 30 minutes at ×1), every sharing city has
  at least 8 people after the first season, more than 15 by tick 450 and
  keeps growing; the greedy class empties the river inside the second
  season and ends with under half the sharing class's people and a sicker
  region. The test notes each map's numbers at ticks 150, 300, 450 and 900.
  One run with every system on: sharing cities average 10.4, 18.2, 25.4 and
  35 people at those ticks on The Valley (10, 17.4, 25 and 37 on Nashville,
  never under 9 at tick 150), and greedy ones 7, 4.8, 3.2 and 3;
  the greedy river collapses at tick 213 (The Valley) and 184 (Nashville).
  Before the playtest balance pass the sharing cities averaged 10, 18, 25
  and 31 and the river collapsed at 263 and 245: the town hall's woodlot
  lets greedy cities build docks and camps sooner. Before land unlocking it
  collapsed inside the first season (under 150): greedy cities now stay too
  small to open their outer fields for free, so most of the river is out of
  reach until they buy land.

All numbers live in `packages/idle/src/content.ts`, apart from the Town
Crier's limits and thresholds (`NEWS` in `packages/idle/src/news.ts`).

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
| Transit Line          | The class, together | 600 coins, 60 wood, 40 clay   | Every city's pollution clears at 8% a day instead of 5%                                                  |
| Water Treatment Plant | The class, together | 550 coins, 30 wood, 70 clay   | The river cleans itself twice as fast (on top of River Protection), and farm runoff no longer reaches it |

- **Shared projects** are one build the whole class pays into, and their
  effect reaches every city, whoever paid. Their prices are for 5 cities
  and scale with the class: a 2-city game pays 2/5, rounded up. Everyone
  sees what share each city paid, so the class can talk about who chipped
  in and who rode free (the commons lesson again).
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
growth: the Water Treatment Plant was finished at tick 386 on The Valley and
420 in Nashville; the Transit Line at 475 and 511; libraries from tick 436
(before the playtest balance pass: 383 and 432, 484 and 541, from 432). The
sharing bots save for research first, so cheaper shared projects finish
them only a little sooner; the class of playtest bots (§Balance targets) is
where the lower prices count.
Saved games from before projects existed come back with none paid.

All numbers live in `packages/idle/src/projects.ts`.

## Research

Each city studies ideas from the **Civic** tab, one at a time. An idea is
paid for in coins when the study starts and is learned a number of days
later (one day is one tick). Research opens when a city has 8 people.

| Branch         | Tier | Idea              | Cost | Days | What it does                                                                                |
| -------------- | ---- | ----------------- | ---- | ---- | ------------------------------------------------------------------------------------------- |
| Green growth   | 1    | Clean Kilns       | 60   | 30   | Clay pits and copper mines make 30% less pollution, but 10% less stuff                      |
| Green growth   | 2    | Careful Harvest   | 150  | 45   | Fishing docks, lumber camps and hunting lodges take 40% less from nature, but make 20% less |
| Green growth   | 3    | Solar Power       | 300  | 60   | Every workplace makes 40% less pollution, but 10% less stuff                                |
| Heavy industry | 1    | Steam Engines     | 60   | 30   | Clay pits and copper mines make 25% more, and 25% more pollution                            |
| Heavy industry | 2    | Big Nets and Saws | 150  | 45   | Fishing docks, lumber camps and hunting lodges make 30% more, and take 30% more from nature |
| Heavy industry | 3    | Factories         | 300  | 60   | Every workplace makes 20% more, and 50% more pollution                                      |
| Civic          | 1    | Public Health     | 80   | 30   | +4 happiness, listed as "Public Health"                                                     |
| Civic          | 2    | Night School      | 200  | 45   | Every workplace makes 5% more                                                               |

- **One branch past tier 1.** Within a branch, ideas go in tier order. A
  city may learn tier 1 of both rival branches, but once it studies a tier-2
  idea in Green growth or Heavy industry, the other branch stops at tier 1.
  Civic is open either way.
- **Effects add up** as named shares, shown by name: Clean Kilns and Solar
  Power together make kilns 70% cleaner. A building never makes, pollutes
  or takes less than nothing. A riverside city's pollution drifts into the
  river, so industry there hurts the river too.
- **Everyone sees the choices.** Every city's branch, ideas and current
  study are public: students see "What other cities chose", the teacher
  console has a Research panel, and the projector's city list shows each
  city's path under its name ("🔬 Green growth: 🧱 Clean Kilns › 🌱 Careful
  Harvest › studying ☀️ Solar Power") at 16 px or more, beside its policies.
- **Industry Limits**, a Town Meeting rule: no city may start Heavy
  industry research past tier 1. What a city already learned stays.

The simulation plays the same sharing class twice, once studying each
branch, for 600 ticks. Heavy industry makes more, so it pays for the Water
Treatment Plant sooner (tick 360 against 386 on The Valley, 395 against 420
in Nashville), while Green growth keeps nature healthier (region health 93
against 81, and 94 against 80). Every city learns tier 2 of its branch, and
a class that saves for research reaches tier 3 within the 600 ticks.

All numbers live in `packages/idle/src/research.ts`.

## Land

A city starts with the land around its town hall: the hall and the 8 cells
next to it. The rest of its fence opens in two outer fields, in order:

| Field | Which cells                                  | Opens for free at | Or buy it earlier for |
| ----- | -------------------------------------------- | ----------------- | --------------------- |
| 1     | The cells two or more rows from the hall     | 8 people          | 40 coins              |
| 2     | The rest (two or more columns from the hall) | 14 people         | 120 coins             |

- A field opens on the first tick the city has enough people, or at once
  when a student buys it from the top of the **Build** tab. Field 2 can't
  open before field 1.
- Building on a locked cell is refused with `LAND_LOCKED` and a message
  saying what opens it. The spot picker and the map's green tiles leave
  locked cells out, because they use the same check.
- On the map, locked cells are greyed out with a padlock on every city, so
  the class can watch towns grow. A student's own locked fields also have a
  tag such as "🔒 8 people or 40 coins".
- Games saved before land unlocking come back with all their land open.

The sharing bots grow into field 1 by tick 150 and field 2 by tick 300
without buying, so the balance above already includes land. The
greedy class can't fit its docks and camps on the home land of most
cities and stays small; its bots buy the next field when they have no spot
left to grab, and still empty the river by about tick 185 to 215.

## Moments

Now and then something small happens on a student's own map: a trade cart
passing by (tap to wave it in: +10 coins) or neighbors offering to help with
the harvest (+6 food). Each city gets one every 90 ticks (3 minutes at ×1),
taking turns between the two, and each stays for 20 ticks (40 seconds at
×1). The first comes after tick 30, and cities' moments are spread apart.

- The schedule comes from the tick, so it is the same on every device and
  replays exactly. The server checks a tap (`tapMoment`) against the moment
  showing now; a late, repeated or made-up tap is refused with `NOT_FOUND`.
  One tap per moment for the whole team. Food from a moment stops at the
  storage cap; a tap that would add nothing is refused with `STORAGE_FULL`
  and the moment stays to tap until it goes. `moment.claimed` logs what was
  really added.
- A moment shows on the city's open land, as a small model with a bobbing
  marker, and as a button beside the map with the time left, so it works
  with a keyboard or screen reader. It is only in that city's players'
  projections: other cities, the teacher and the projector never see it,
  so it is never a race.
- It's never needed. The simulation plays a class that taps every moment
  (32 taps in 600 ticks) against one that taps none: population ends the
  same and the shared projects finish within 4 ticks of when they would
  anyway (10 to 18 ticks sooner before the playtest balance pass made them
  cheaper).

All numbers live in `packages/idle/src/land.ts` and
`packages/idle/src/moments.ts`.

## Balance targets

A 10-student class playtest (900 days at ×4 on Nashville, two bots per
city) found that cities without woods stalled (Germantown at 6 people with
0 to 5 wood and 476 to 812 unspent coins), The Gulch starved at 5 people,
East Nashville ran away with 26 to 32 people, no shared project was
finished, upgrades were rare (2 a game), 47 of 52 trade offers expired
unanswered, and selling 10 food paid 10 coins while buying 10 cost 30.

**A class of playtest bots.** Besides the sharing and greedy classes,
`simulate.test.ts` plays a class modelled on the playtest: two students per
city, each with a habit (grabbing nature, building, policies and research,
paying into projects, trading), each acting in about one tick in 5 (the
playtest's pace at ×4) and picking at random among what its habit does,
from a seeded generator so every game replays exactly. The teacher puts the
playtest's rules to a vote at day 160 and 480 and sets off a drought and a
flood. It plays 10 games per map, moving the pairs of habits one city on
each game, so every spot on the map gets every pair twice.

The simulation checks these targets on both maps (before and after are The
Valley / Nashville):

| Class    | Target                                                                                                             | Before the pass                      | After         |
| -------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------ | ------------- |
| Sharing  | Every city has 12 or more people at tick 900, and the biggest at most 2.5 times the smallest                       | 30–35 / 35                           | 34–39 / 34–39 |
| Sharing  | A shared project is built by tick 900                                                                              | Tick 401 / 447                       | 386 / 420     |
| Sharing  | Every city makes 3 or more upgrades with copper it holds (goal rewards), never mining or buying it                 | 2 each                               | 5 each        |
| Greedy   | The river collapses before tick 300, and the class ends with under half the sharing class's people and less health | Tick 263 / 245                       | 213 / 184     |
| Playtest | Every spot on the map averages 12 or more people at tick 900                                                       | Lowest 8.9 (Blue) / 8.9 (Germantown) | 17.2 / 13.6   |
| Playtest | The best spot averages at most 2.5 times the worst                                                                 | 2.8 / 2.5                            | 1.5 / 1.7     |
| Playtest | A shared project is built in at least half of the 10 games                                                         | 5 / 0                                | 7 / 7         |

Also measured in the playtest class, not checked: 11.2 / 4.9 upgrades a
game before and 19.1 / 15.6 after; 38 / 39 of the 50 cities reached 10
people (and so saw every unlock card) before, 45 / 45 after. Bigger cities
lean harder on the river: it collapsed in 5 of the 20 games after the pass
(none before), each time in a class that voted River Protection down; once
River Protection passes the river stays near full.

**The playtest again.** The same 10-bot playtest on the tuned build
finished both shared projects (the Water Treatment Plant on day 672 and the
Transit Line on day 720, paid by Sylvan Park and The Gulch) and Sylvan
Park's Library and Monument; 13 buildings were upgraded (2 before); The
Gulch grew to 16 people (5 and 11 in the two runs before) and 12 South to
15 (11 and 13). Germantown still stopped at 6: its home land filled with
workplaces before it had the 8 people that open its next field, and the
playtest bots never bought land. East Nashville still led with 32 people.
Fewer offers were sent (10, against 52 and 44) because offers now stay open
longer and the bots that sent them hit the limit of 5 open offers.

**What changed.**

| Number                                 | Before                               | After                                             |
| -------------------------------------- | ------------------------------------ | ------------------------------------------------- |
| Town hall output a day                 | 0.5 food                             | 0.5 food and 0.2 wood (`BUILDINGS.hall`)          |
| Transit Line price (5 cities)          | 900 coins, 80 wood, 60 clay          | 600 coins, 60 wood, 40 clay                       |
| Water Treatment Plant price (5 cities) | 800 coins, 40 wood, 100 clay         | 550 coins, 30 wood, 70 clay                       |
| Copper to upgrade to level 2           | 3                                    | 2 (`UPGRADE_COPPER`)                              |
| Growing Town reward                    | 15 wood, 10 clay                     | 15 wood, 10 clay, 3 copper                        |
| Market price step                      | Whole coins                          | Half coins (`MARKET.priceStep`)                   |
| "People need jobs"                     | −5 at 4 or more without a job        | −5 at 4, 1 more each past that, to −10            |
| Trade offer life                       | 90 ticks at every speed (45 s at ×4) | 90 ticks times the speed (3 minutes at any speed) |

The woodlot is what makes the map fair, the cheaper shared projects are
what get them built, and the copper gives every city that reaches 10 people
an upgrade. The market, jobs and trade changes answer what the playtest's
students ran into; no balance target checks them.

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
   change. A roster change that parses but is refused (no such student, no
   such city, or a new name that breaks the name rules) is logged under its
   type with the change, never the typed name (EVENTS EVT-039). Messages
   over 16 KB close the connection. An error inside the
   engine fails that action with `INTERNAL` instead of stopping the server,
   and the attempt is logged as rejected with `INTERNAL`.
2. Every change broadcasts a full, versioned projection per audience:
   - **Player:** their own city in full, other cities' public faces only.
     A trade's event reaches them without the other city's coins and goods,
     and a trade refused because of what the other city holds doesn't say
     what or which city.
   - **Teacher:** everything, plus the roster.
   - **Projector:** public information only.
   - **Everyone:** the same Town Crier feed, built only from public facts.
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
| `/sandbox/projector/:code` | Classroom screen                | Whole world, leaderboards, region health, meeting status and results; the debrief once the game ends |
| `/sandbox/debug/:code`     | Anyone                          | Raw projection and live event log for this device                                                    |
| `/sandbox/lab`             | Developers (dev only)           | One click: teacher, projector and 4 students side by side                                            |

**Devices.** Every route is blocked on phones: a screen whose short side is
under 600 CSS px gets a friendly message. iPads, Chromebooks and computers
pass. The check uses screen size, not the user agent, because iPad Safari
reports itself as a Mac. `SandboxRoutes.tsx` wraps every route in
`DeviceGate` (`apps/web/src/components/DeviceGate.tsx`). This is the
sandbox's exception to REQ-100 and REQ-101, which keep phones for the main
game.

**No WebGL.** The 3D map is drawn with WebGL, and it loads only on
`/sandbox/*` routes, outside the main game's initial JavaScript (REQ-102).
On a device that can't draw it (`apps/web/src/world/WebGLBoundary.tsx`), the
play screen says "This device can't show the 3D city" and the panels still
work; the teacher console, the projector and the join page leave the map out.

- **Upright screens.** On a screen taller than it is wide (an iPad held
  upright), the play page and the projector put their panels under the map
  instead of beside it, so the map keeps the full width. On the play page
  the Build list then shows two columns. Turning the device or resizing the
  window lays the page out again at once, mid-game: the map's canvas
  follows its box, and the panels move beside or under it.
- **Big numbers.** The city strip shows counts up to 9,999 with a
  thousands separator ("3,412") and larger ones compactly ("12.3K",
  "1.2M"), so a rich city's coins still fit.
- **Cards over the map.** The city strip, the tutorial (or an unlock card
  and the advisor), and the lobby, pause or game-over card stack in one
  column at the top of the map, so none covers another's buttons. The
  column is never taller than the map: on a short map (an iPad held
  upright) the cards under the city strip shrink and scroll inside
  themselves instead of running under the panels. The tutorial is hidden
  once the game has ended.
- **Touch.** On a touch screen (CSS `any-pointer: coarse`) every sandbox
  control is at least 44×44 CSS px, and taps on controls don't wait for a
  double-tap zoom. Text fields students type in on an iPad are 16 px, so
  Safari doesn't zoom in when they are focused.
- **The map and touch.** On the play page and the projector, one finger pans
  the map and two fingers pinch to zoom; the page itself never scrolls or
  zooms. The teacher console's map sits in a page that scrolls, so there an
  up-and-down swipe scrolls the page and sideways drags and pinches move the
  map.
- **Spot picker.** A grey spot can be pressed too: it says why nothing can
  be built there, as tapping that tile on the map does.
- **Only what the game takes.** Students' actions are taken only while the
  game runs, so before it starts, while it is paused, during a Town Meeting
  and once it has ended, every button that changes the city is disabled
  (buildings, land, upgrades, the market, trades, policies, research and
  projects), and a building being placed is put away. While it runs, a
  market order the city can't pay for, doesn't hold enough to sell, can't
  store, or the market doesn't have enough for is disabled, with the game's
  reason under its buttons (`marketProblem`, the check the game itself
  runs); so is an upgrade the city can't pay for. In the Trade tab, **Send
  offer** is disabled, with the reason, when the city offers more than it
  holds or already has 5 offers open (`offerProblem`), and **Accept** when
  the city can't pay its side or store what it would get (`takeProblem`).
  Whether the other city can still pay or store its side stays private, so
  that refusal can still come from the game.
- **Reloads.** The tutorial remembers the step a student reached on that
  device, so a reload carries on from there. iPad Safari reloads a tab it
  put to sleep when the student comes back to it.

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
letters, numbers, spaces, `_`, `'` or `-`, must pass the main game's
profanity filter (`apps/server/src/game/player-names.ts`; "Please pick
another name."), and are compared in lower case after NFKC, so "𝐀𝐧𝐚" and
"Ａｎａ" count as "Ana". A teacher's rename follows the same rules. Every
refused join is logged as a rejected `player.joined` with its error code
and nothing the student typed (EVENTS EVT-040).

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

| Check                                               | What it proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                          | Rules and map checks, balance simulations on every map, socket tests with a teacher and 5 students on a real server (sync, privacy, trades, market, meeting, retries, reconnects, roster, tick loop, team attribution), saving and a full server restart, and exports                                                                                                                                                                                                                                                                                       |
| `npm run test:e2e`                                  | Also in CI. Real browsers against the production build: teacher creates, 2 students join, tutorial, build, sync, Town Meeting, season report, reflection, projector; phones blocked, iPads allowed; `sandbox-devices.spec.ts` plays on iPad (portrait, landscape, mini) and Chromebook sizes with touch, and checks overflow, touch targets, covered buttons, dialogs, unlock cards and map gestures; `sandbox-resize.spec.ts` resizes and turns one game through Chromebook and iPad sizes and checks the layout, the canvas, big numbers and taps at each |
| `npm run bots -- --create --players 30 --minutes 2` | A full class against a running server (`--url` defaults to `http://localhost:3000`, `--map nashville`): action latency and tick timing                                                                                                                                                                                                                                                                                                                                                                                                                      |

One measured run on a laptop: 30 bots at ×2 speed had acks at p50 1 ms and
p95 13 ms, and ticks arrived every 1001 ms (2 s ÷ 2).

## Limits

- **Teacher identity is a token** saved in the browser that created the game.
  It does not use the main game's teacher accounts.
- **Real devices.** Performance is checked in desktop Chrome and headless
  Chromium only, not on a real Chromebook or iPad. Touch and layout are
  checked with Chromium pretending to be an iPad, not in Safari.
- **Balance is checked by bots, not children.** It needs a playtest.
