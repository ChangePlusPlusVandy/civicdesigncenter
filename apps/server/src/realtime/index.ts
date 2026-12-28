// The main game's Socket.IO gateway (docs/agents/ARCHITECTURE.md §5, §6): auth
// middleware, rooms, and full-state projections per audience. The idle
// sandbox runs separately on the /sandbox namespace.

import { eq } from "drizzle-orm";
import type { Namespace, Server, Socket } from "socket.io";
import { project, type GameState, type Projection } from "@cs/engine";
import {
  GAME_SOCKET_EVENTS,
  type Audience,
  type ClosedMessage,
  type Scenario,
  type SocketConnectError,
  type StateMessage,
} from "@cs/shared";
import { games, snapshots } from "../db/drizzle-schema.ts";
import type { Authenticator, Db, Handshake, SocketSession } from "./auth.ts";
import { scenarioOf } from "../game/scenarios.ts";
import { roomInfo, type Roster, type RosterLoader } from "./roster.ts";
import { rooms } from "./rooms.ts";

export { anyOf, playerTokenAuth } from "./auth.ts";
export type { Authenticator, Db, Handshake, SocketSession } from "./auth.ts";
export { rosterLoader } from "./roster.ts";

export type Snapshot = { state: GameState; version: number };

// Reads a game's scenario and latest state, or null if it has none yet.
export type SnapshotLoader = (
  gameId: number,
) => Promise<(Snapshot & { scenario: Scenario }) | null>;

export type ActionAck = (reply: unknown) => void;

// Handles one `action` message. The action pipeline plugs in
// here; it validates `raw` (ARCH-081), runs the engine, saves, then calls
// `broadcast` and acks (ARCH-010, ARCH-016).
export type ActionHandler = (
  session: SocketSession,
  raw: unknown,
  ack: ActionAck,
) => void;

export type RealtimeOptions = {
  authenticate: Authenticator;
  loadSnapshot: SnapshotLoader;
  loadRoster: RosterLoader;
  onAction?: ActionHandler;
};

type SocketData = {
  session: SocketSession;
  audience: Audience;
  // The room of the sockets that receive the same projection as this one.
  stateRoom: string;
  // The room info this socket was last sent, as JSON; null until it has its
  // first state.
  sentRoom: string | null;
};

// What a game's connected clients are shown. Held only while the game has
// sockets.
type View = { scenario?: Scenario; roster?: Roster; snapshot?: Snapshot };

export type Team = { teamId: number | null; cityId: string | null };

// A class arrives within seconds; one refresh covers a burst of arrivals.
const PRESENCE_DELAY_MS = 250;

// The latest snapshot's state and version (ARCH-052).
export function snapshotLoader(getDb: () => Promise<Db> | Db): SnapshotLoader {
  return async (gameId) => {
    const db = await getDb();
    const [row] = await db
      .select({
        scenarioId: games.scenario_id,
        scenario: games.scenario,
        state: snapshots.state,
        version: snapshots.version,
      })
      .from(snapshots)
      .innerJoin(games, eq(games.game_id, snapshots.game_id))
      .where(eq(snapshots.game_id, gameId))
      .limit(1);
    return row
      ? {
          scenario: scenarioOf(row),
          state: row.state as GameState,
          version: row.version,
        }
      : null;
  };
}

// The audience a session sees, and the room it receives it through. Every
// player role sees the team view. A seat without a team receives its
// (city-less) team view through its own player room.
function audienceOf(session: SocketSession): {
  audience: Audience;
  stateRoom: string;
} {
  switch (session.kind) {
    case "teacher":
      return {
        audience: { kind: "teacher" },
        stateRoom: rooms.teacher(session.gameId),
      };
    case "projector":
      return {
        audience: { kind: "projector" },
        stateRoom: rooms.projector(session.gameId),
      };
    case "player":
      return {
        audience: { kind: "team", cityId: session.cityId },
        stateRoom:
          session.teamId === null
            ? rooms.player(session.gameId, session.participantId)
            : rooms.team(session.gameId, session.teamId),
      };
  }
}

// Every room a session joins (ARCH-020).
function roomsOf(session: SocketSession): string[] {
  const game = rooms.game(session.gameId);
  switch (session.kind) {
    case "teacher":
      return [game, rooms.teacher(session.gameId)];
    case "projector":
      return [game, rooms.projector(session.gameId)];
    case "player":
      return [
        game,
        rooms.player(session.gameId, session.participantId),
        ...(session.teamId === null
          ? []
          : [rooms.team(session.gameId, session.teamId)]),
      ];
  }
}

const reject = (code: SocketConnectError) => new Error(code);

export class Realtime {
  readonly nsp: Namespace;
  private readonly views = new Map<number, View>();
  private readonly presence = new Map<number, NodeJS.Timeout>();

  constructor(
    io: Server,
    private readonly options: RealtimeOptions,
  ) {
    this.nsp = io.of("/");

    // ARCH-080: every connection authenticates before it joins any room.
    this.nsp.use((socket, next) => {
      options.authenticate(handshakeOf(socket)).then(
        (session) => {
          if (!session) return next(reject("UNAUTHORIZED"));
          const data: SocketData = {
            session,
            ...audienceOf(session),
            sentRoom: null,
          };
          socket.data = data;
          next();
        },
        (error: unknown) => {
          console.error("socket auth failed:", errorKind(error));
          next(reject("INTERNAL"));
        },
      );
    });

    this.nsp.on("connection", (socket) => {
      this.onConnection(socket).catch((error: unknown) =>
        console.error("socket setup failed:", errorKind(error)),
      );
    });
  }

  private async onConnection(socket: Socket) {
    const data = socket.data as SocketData;
    const { gameId } = data.session;
    // Join before loading, so a change during the load still arrives.
    const joined = Promise.resolve(socket.join(roomsOf(data.session)));
    // A kick or move that landed between sign-in and the join is found by a
    // second look. Actions wait for it, so none runs with credentials the
    // server has withdrawn (ARCH-026, ARCH-035). If the look fails, the
    // socket is closed and the client reconnects.
    const rechecked = joined
      .then(() => this.recheck(socket))
      .catch((error: unknown) => {
        console.error("socket recheck failed:", errorKind(error));
        if (data.session.kind === "player") data.session.revoked = true;
        socket.disconnect(true);
      });
    if (this.options.onAction) {
      const handle = this.options.onAction;
      socket.on(GAME_SOCKET_EVENTS.action, (raw: unknown, ack?: unknown) => {
        void rechecked.then(() =>
          handle(
            data.session,
            raw,
            typeof ack === "function" ? (ack as ActionAck) : () => {},
          ),
        );
      });
    }
    socket.on("disconnect", () => {
      if (this.socketsIn(rooms.game(gameId)).length === 0) {
        // Nothing of the game is kept once its last socket leaves.
        this.views.delete(gameId);
        clearTimeout(this.presence.get(gameId));
        this.presence.delete(gameId);
      } else {
        this.refreshPresence(gameId);
      }
    });
    await joined;
    const [snapshot, roster] = await Promise.all([
      this.options.loadSnapshot(gameId),
      this.options.loadRoster(gameId),
      rechecked,
    ]);
    if (!snapshot || !roster || !socket.connected) return;

    const view = this.viewOf(gameId);
    view.scenario ??= snapshot.scenario;
    // One already there is as new or newer: rosterChanged keeps it current.
    view.roster ??= roster;
    if (!view.snapshot || snapshot.version > view.snapshot.version) {
      view.snapshot = { state: snapshot.state, version: snapshot.version };
    }
    socket.emit(GAME_SOCKET_EVENTS.scenario, view.scenario);
    // ARCH-021: the full projection with its version on every (re)connect.
    this.send(gameId, [socket]);
    this.refreshPresence(gameId);
  }

  // A kick, re-join or move between a player's sign-in and the moment their
  // socket joined its rooms did not reach the socket, so look once more.
  private async recheck(socket: Socket) {
    const { session } = socket.data as SocketData;
    if (session.kind !== "player") return;
    const { teamId } = session;
    const now = await this.options.authenticate(handshakeOf(socket));
    if (now?.kind !== "player") {
      session.revoked = true;
      socket.disconnect(true);
    } else if (session.teamId === teamId && now.teamId !== teamId) {
      moveSocket(socket, now);
    }
  }

  // Sends each audience in the game its full projection of `state` with
  // `version` (ARCH-021). The action pipeline calls it after every accepted
  // action is committed.
  broadcast(gameId: number, state: GameState, version: number) {
    const sockets = this.socketsIn(rooms.game(gameId));
    if (sockets.length === 0) return;
    const view = this.viewOf(gameId);
    if (!view.snapshot || version >= view.snapshot.version) {
      view.snapshot = { state, version };
    }
    this.send(gameId, sockets.filter(hasState));
  }

  // Call after a change to the game's players, teams or lock is committed,
  // and before the game's lock is released, so loads finish in order.
  async rosterChanged(gameId: number) {
    if (this.socketsIn(rooms.game(gameId)).length === 0) return;
    const roster = await this.options.loadRoster(gameId);
    if (!roster) return;
    this.viewOf(gameId).roster = roster;
    this.refreshPresence(gameId);
  }

  // Moves a player's live sockets to another team: what they may see, and
  // the city their actions are for.
  movePlayer(gameId: number, participantId: string, team: Team) {
    for (const socket of this.socketsIn(rooms.player(gameId, participantId))) {
      moveSocket(socket, team);
    }
  }

  // Disconnects a player's sockets, except those opened with `keepTokenHash`.
  // A re-join calls it with the new token's hash (ARCH-035); a kick or a seat
  // reset calls it without one, and with its `reason`. Each socket is first
  // told the reason (ARCH-038). Returns how many sockets it closed.
  disconnectPlayer(
    gameId: number,
    participantId: string,
    keepTokenHash?: string,
    reason: ClosedMessage["reason"] = "REPLACED",
  ): number {
    let closed = 0;
    for (const socket of this.socketsIn(rooms.player(gameId, participantId))) {
      const { session } = socket.data as SocketData;
      if (session.kind !== "player") continue;
      if (keepTokenHash !== undefined && session.tokenHash === keepTokenHash) {
        continue;
      }
      session.revoked = true;
      // Sent before the close, so it arrives first.
      socket.emit(GAME_SOCKET_EVENTS.closed, {
        reason,
      } satisfies ClosedMessage);
      socket.disconnect(true);
      closed++;
    }
    return closed;
  }

  // Re-sends the current state, at the same version, to every client whose
  // room info is out of date.
  private refreshPresence(gameId: number) {
    if (this.presence.has(gameId)) return;
    const timer = setTimeout(() => {
      this.presence.delete(gameId);
      try {
        this.send(
          gameId,
          this.socketsIn(rooms.game(gameId)).filter(hasState),
          true,
        );
      } catch (error) {
        console.error("presence refresh failed:", errorKind(error));
      }
    }, PRESENCE_DELAY_MS);
    timer.unref();
    this.presence.set(gameId, timer);
  }

  // Projects once per audience, not per socket.
  private send(gameId: number, sockets: Socket[], onlyNewRoom = false) {
    const { scenario, roster, snapshot } = this.views.get(gameId) ?? {};
    if (!scenario || !roster || !snapshot) return;
    const isConnected = (participantId: string) =>
      this.nsp.adapter.rooms.has(rooms.player(gameId, participantId));
    for (const members of groupBy(sockets, stateRoomOf).values()) {
      const { session, audience } = members[0]!.data as SocketData;
      const room = roomInfo(roster, session, isConnected);
      const sentRoom = JSON.stringify(room);
      const receivers = onlyNewRoom
        ? members.filter((s) => (s.data as SocketData).sentRoom !== sentRoom)
        : members;
      if (receivers.length === 0) continue;
      const message: StateMessage<Projection> = {
        version: snapshot.version,
        state: project(scenario, snapshot.state, audience),
        room,
      };
      for (const socket of receivers) {
        (socket.data as SocketData).sentRoom = sentRoom;
        socket.emit(GAME_SOCKET_EVENTS.state, message);
      }
    }
  }

  private viewOf(gameId: number): View {
    let view = this.views.get(gameId);
    if (!view) {
      view = {};
      this.views.set(gameId, view);
    }
    return view;
  }

  private socketsIn(room: string): Socket[] {
    return [...(this.nsp.adapter.rooms.get(room) ?? [])].flatMap(
      (id) => this.nsp.sockets.get(id) ?? [],
    );
  }
}

function handshakeOf(socket: Socket): Handshake {
  return {
    auth: (socket.handshake.auth ?? {}) as Record<string, unknown>,
    headers: socket.handshake.headers,
  };
}

const stateRoomOf = (socket: Socket) => (socket.data as SocketData).stateRoom;

// A socket still being set up gets its first state from onConnection, after
// the scenario.
const hasState = (socket: Socket) =>
  (socket.data as SocketData).sentRoom !== null;

// Changes the session in place: actions already waiting for the game's lock
// hold the same object.
function moveSocket(socket: Socket, { teamId, cityId }: Team) {
  const data = socket.data as SocketData;
  const { session } = data;
  if (session.kind !== "player") return;
  for (const room of roomsOf(session)) void socket.leave(room);
  Object.assign(session, { teamId, cityId });
  Object.assign(data, audienceOf(session));
  void socket.join(roomsOf(session));
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}

// A failed query's message quotes its parameters, which can include a
// token hash (ARCH-082), so only the error's code or name is logged.
export function errorKind(error: unknown): string {
  const e = error as {
    cause?: { code?: unknown };
    code?: unknown;
    name?: unknown;
  };
  return String(e?.cause?.code ?? e?.code ?? e?.name ?? "unknown");
}
