// The main game's Socket.IO contract (docs/ARCHITECTURE.md §5). The idle
// sandbox has its own contract in @cs/idle on the /sandbox namespace.

import type { RoomInfo } from "./api.ts";

// Who a projection is for (ARCH-023). `cityId` is the scenario city the
// team plays, or null for a seat not yet assigned to a team (RULE-021).
// `player` is reserved for the later per-student trade-only view; today it
// receives the same data as `team` (ARCHITECTURE §5 table).
export type Audience =
  | { kind: "teacher" }
  | { kind: "projector" }
  | { kind: "team"; cityId: string | null }
  | { kind: "player"; cityId: string | null; participantId: string };

export type AudienceKind = Audience["kind"];

// What the client puts in the Socket.IO `auth` payload (ARCH-032).
export type GameSocketAuth = { token: string };

// A projector authenticates with the room code and the game's projector key,
// which only the teacher can read (ARCH-036). It receives only the
// `projector` audience and cannot act.
export type ProjectorSocketAuth = { roomCode: string; projectorKey: string };

// A teacher authenticates with the Better Auth session cookie of the
// handshake request, and names the game to open (ARCH-041).
export type TeacherSocketAuth = { teacherGameId: number };

// The ack of every `action` message (ARCH-016). `pin` answers only the
// teacher's resetSeat, once: a retried action (ARCH-012) gets the ack
// without it.
export type ActionReply =
  { ok: true; version: number; pin?: string } | { ok: false; code: string };

export const GAME_SOCKET_EVENTS = {
  // server -> client: a full projection with its version (ARCH-021)
  // The game's scenario, sent once per connection before the first state. It
  // never changes while a game exists.
  scenario: "scenario",
  state: "state",
  // client -> server: an action intent, answered by an ack (ARCH-016)
  action: "action",
  // server -> client: why the server is about to close this player's
  // connection, a ClosedMessage (ARCH-038)
  closed: "closed",
} as const;

// Why the server closed a player's connection (ARCH-038): a teacher kicked
// them, they joined again elsewhere (ARCH-035), or a teacher reset the seat.
export const SOCKET_CLOSE_REASONS = [
  "KICKED",
  "REPLACED",
  "SEAT_RESET",
] as const;
export type SocketCloseReason = (typeof SOCKET_CLOSE_REASONS)[number];
// The reasons by name, for the server code that closes connections. They are
// not action error codes: the client shows each on its own screen.
export const CLOSE_REASON = {
  kicked: "KICKED",
  replaced: "REPLACED",
  seatReset: "SEAT_RESET",
} as const satisfies Record<string, SocketCloseReason>;
export type ClosedMessage = { reason: SocketCloseReason };

// Codes in a rejected connection's `connect_error` message (ARCH-026).
export const SOCKET_CONNECT_ERRORS = ["UNAUTHORIZED", "INTERNAL"] as const;
export type SocketConnectError = (typeof SOCKET_CONNECT_ERRORS)[number];

// Body of every `state` message. Clients discard any message whose version
// is lower than the one they hold (ARCH-022).
export type StateMessage<P> = { version: number; state: P; room: RoomInfo };
