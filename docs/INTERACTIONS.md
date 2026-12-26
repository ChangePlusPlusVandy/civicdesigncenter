# How the pieces connect

Diagrams of the system, a player's action, the screens and a game's phases.

For a clickable version with more detail, open
[`diagrams/system-map.html`](diagrams/system-map.html) in a browser from a
local checkout.

## Components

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

## Action round trip

What happens when a player does something, such as placing a bid.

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
  Note over C,A: A malformed message (INVALID) and a retry are answered<br/>before this point, and nothing is written
```

## Screen flow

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

## Game lifecycle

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
  ended --> [*]
```

`pauseGame` and `resumeGame` toggle the `paused` flag in `auction`, `build`
or `resolve` without changing the phase.

## Responsibilities by phase

| Actor     | Lobby                                   | Auction                           | Build                                      | Resolve                              | Ended            |
| --------- | --------------------------------------- | --------------------------------- | ------------------------------------------ | ------------------------------------ | ---------------- |
| Teacher   | Assign teams; rename, kick, lock; start | Watch ready-up; advance, pause    | Advance, pause                             | Review stats; advance, pause         | Export the log   |
| Player    | Join and wait                           | Change sealed bids; set ready     | Place, remove, toggle buildings; set ready | View production and stats            | View final stats |
| Gifts     | —                                       | Any player, no approval           | Any player, no approval                    | Any player, no approval              | —                |
| Projector | Room code, joined teams                 | Lots, ready count; no bid amounts | World map                                  | City stats side by side              | Final results    |
| Engine    | Load scenario, seed RNG                 | Draw lots; resolve bids and ties  | Placement, adjacency, employment cap       | Production, stats, nature, snapshot  | —                |
| Events    | `teacher.*`, `game.started`             | `auction.*`                       | `building.*`, `auction.ready_set`          | `production.building_ran`, `round.*` | `game.ended`     |

`teacher.*` adjustments, `trade.gift_sent`, `phase.advanced`, `game.paused` and `game.resumed` can
occur in `auction`, `build` and `resolve`.
