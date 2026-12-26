# Interactions

| Field         | Value                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| Status        | Active                                                                                                       |
| Applies to    | Whole system                                                                                                 |
| Last reviewed | 2026-12-25                                                                                                   |
| Related       | [`ARCHITECTURE.md`](ARCHITECTURE.md), [`GAME-RULES.md`](GAME-RULES.md), [`REQUIREMENTS.md`](REQUIREMENTS.md) |

## 1. Scope

Diagrams of how components, screens and game phases connect. They illustrate
the normative documents and add no requirements of their own. When a diagram
and a specification disagree, the specification wins and the diagram is a
bug.

Mermaid source below is canonical. An interactive version with per-component
details and issue links is in
[`diagrams/system-map.html`](diagrams/system-map.html); open it in a browser
from a local checkout and keep it in sync (SPEC-GUIDELINES §8).

Everything shown is implemented on `main`.

## 2. Components

```mermaid
flowchart LR
  subgraph Devices
    T["Teacher console<br/>/teach, /teach/:gameId"]
    S["Student device<br/>/city/:code, /play/:code"]
    P["Projector<br/>/projector/:code"]
  end

  subgraph Web["apps/web"]
    R["Router + AppLayout"]
    J["Join form"]
    A["Teacher sign-in"]
    U["useRoom hook"]
    V["Game views and scenario form"]
  end

  subgraph Server["apps/server"]
    BA["Better Auth + game_roles"]
    REST["REST: join, games, scenarios, export"]
    WS["Socket.IO gateway"]
    PIPE["Action pipeline"]
    PROJ["project(scenario, state, audience)"]
    STATIC["Static SPA + fallback"]
  end

  subgraph Packages["packages and data"]
    SH["@cs/shared"]
    EN["@cs/engine"]
    SC["Scenarios JSON"]
    DB[("Postgres: PGlite / Neon")]
    EX["CSV export"]
  end

  T -- "sign in" --> A --> BA
  S -- "room code, name, PIN" --> J -- "POST join" --> REST -- "player, token hash" --> DB
  T & S & P --> V
  V <--> U
  U -- "emit action" --> WS -- "actor + intent" --> PIPE
  PIPE -- "reduce()" --> EN
  SC --> EN
  PIPE -- "events + snapshot" --> DB
  PIPE -- "new state" --> PROJ -- "full state + version" --> U
  DB --> EX
  STATIC -. "serves" .-> R
  SH -. "types, schemas, can()" .-> J & PIPE

```

## 3. Action round trip

One player action, end to end (ARCHITECTURE §4).

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (useRoom)
  participant G as Socket.IO gateway
  participant A as Action pipeline
  participant E as @cs/engine
  participant D as Postgres
  participant R as Audience rooms

  C->>G: emit("action", { clientActionId, type, payload })
  G->>A: actor { gameId, participantId, teamId, role } + intent
  A->>A: lock game · zod parse · de-duplicate clientActionId
  A->>A: can(role, type)
  A->>A: map team to city (teams.city_key)
  A->>E: reduce(scenario, state, { ...intent, actor, at })
  alt accepted
    E-->>A: { ok: true, state, events }
    A->>D: insert events (city ids → team_id) · update snapshot WHERE version = v
    D-->>A: commit, version v + 1
    A->>R: project(state, audience) → full state + version
    A-->>C: ack({ ok: true, version })
  else FORBIDDEN or { ok: false, error }
    A->>D: insert one event, outcome: rejected (own transaction)
    A-->>C: ack({ ok: false, code }), state unchanged
  end
  Note over C,A: A malformed message (INVALID) and a retry are answered<br/>before this point, and nothing is written (ARCH-012, ARCH-014)
```

## 4. Screen flow

```mermaid
flowchart LR
  H["/ Home"] --> JN["/join<br/>room code + username + PIN"]
  JN -- "POST /api/games/:code/join<br/>token → localStorage" --> C["/city/:code<br/>city view"]
  C --> AU["Auction: bids, ready"]
  AU --> BU["Build: place, remove, toggle, ready"]
  BU --> RS["Resolve: stats"]
  RS -- next round --> AU
  C -. "gift: auction, build, resolve" .-> C
  C <-- "name button" --> PL["/play/:code<br/>trade view: status, gifts"]

  H --> TE["/teach<br/>sign in, games, new-game form"]
  TE --> TG["/teach/:gameId<br/>lobby, run, moderate, adjust"]
  TG -- opens --> PR["/projector/:code"]
```

## 5. Game lifecycle

```mermaid
stateDiagram-v2
  [*] --> lobby
  lobby --> auction: startGame (round 1)
  auction --> build: advancePhase
  build --> resolve: advancePhase (production, stats)
  resolve --> auction: advancePhase (round + 1)
  resolve --> ended: advancePhase, resources exhausted
  lobby --> ended: endGame
  auction --> ended: endGame
  build --> ended: endGame
  resolve --> ended: endGame
  ended --> ended: showDebrief
  ended --> [*]
```

`pauseGame` and `resumeGame` toggle the `paused` flag in `auction`, `build`
or `resolve` without changing the phase.

## 6. Responsibilities by phase

| Actor     | Lobby                                   | Auction                           | Build                                      | Resolve                                           | Ended                                                              |
| --------- | --------------------------------------- | --------------------------------- | ------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------ |
| Teacher   | Assign teams; rename, kick, lock; start | Watch ready-up; advance, pause    | Advance, pause                             | Review stats; advance, pause                      | Debrief: show it on the projector; export the log                  |
| Player    | Join and wait                           | Change sealed bids; set ready     | Place, remove, toggle buildings; set ready | View production and stats                         | View final stats and the city round by round                       |
| Gifts     | —                                       | Any player, no approval           | Any player, no approval                    | Any player, no approval                           | —                                                                  |
| Projector | Room code, joined teams                 | Lots, ready count; no bid amounts | World map                                  | City stats side by side                           | Class totals, or the debrief: nature over the rounds and questions |
| Engine    | Load scenario, seed RNG                 | Draw lots; resolve bids and ties  | Placement, adjacency, employment cap       | Production, stats, nature, snapshot, round record | `showDebrief` only                                                 |
| Events    | `teacher.*`, `game.started`             | `auction.*`                       | `building.*`, `auction.ready_set`          | `production.building_ran`, `round.*`              | `game.ended`, `teacher.debrief_shown`                              |

`teacher.*` adjustments, `trade.gift_sent`, `phase.advanced`, `game.paused` and `game.resumed` can
occur in `auction`, `build` and `resolve`.
