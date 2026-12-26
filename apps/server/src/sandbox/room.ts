import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  SCHEMA_VERSION,
  TICK_MS,
  catalogProblem,
  createGame,
  project,
  reduce,
  withDefaults,
  type Ack,
  type Actor,
  type AdminMessage,
  type CityId,
  type ClientIntent,
  type Contribution,
  type GameEvent,
  type IdleState,
  type LoggedEvent,
  type MapId,
  type Projection,
  type RosterEntry,
} from "@cs/idle";
import { cleanName, isProfane } from "../game/player-names.ts";
import { RateLimit } from "../rate-limit.ts";
import type { SavedGame, SavedPlayer } from "./store.ts";

// A student in a game, as the room keeps them.
export type Player = SavedPlayer;

// Who a connection is: the teacher, a student, or the read-only projector.
export type Identity =
  | { kind: "teacher" }
  | { kind: "player"; player: Player }
  | { kind: "projector" };

// How a room starts: a new game, or one restored from the database.
export interface RoomOptions {
  cityCount?: number;
  mapId?: MapId;
  // Milliseconds per tick at speed ×1. 0 turns the timer off (tests tick by hand).
  tickMs?: number;
  onChange?: (room: GameRoom, events: LoggedEvent[]) => void;
  // Most students the game takes (ARCH-099). Unlimited when unset.
  maxPlayers?: number;
  // Picks up a saved game instead of starting a new one.
  restore?: { game: SavedGame; log: LoggedEvent[] };
}

const CONTRIBUTION_KEYS: Record<string, keyof Contribution> = {
  build: "builds",
  upgrade: "upgrades",
  upgradeAll: "upgrades",
  proposeTrade: "trades",
  acceptTrade: "trades",
  marketBuy: "market",
  marketSell: "market",
  vote: "votes",
  setCityPolicy: "policies",
  reflect: "reflections",
  contribute: "civic",
  research: "civic",
  buyLand: "civic",
  tapMoment: "civic",
};

function emptyContribution(): Contribution {
  return {
    builds: 0,
    upgrades: 0,
    trades: 0,
    market: 0,
    votes: 0,
    reflections: 0,
    policies: 0,
    civic: 0,
  };
}

// SHA-256 of a join token, as hex. Only hashes are stored.
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const newToken = () => randomBytes(18).toString("base64url");

// Why a name or a join was refused: a code for the client and a message to
// show the student.
interface Refusal<Code extends string = string> {
  error: Code;
  message: string;
}

const NAME_PATTERN = /^[\p{L}\p{N} _'-]{2,24}$/u;
// What two names are compared on. Older saves may hold names from before NFKC.
const foldName = (name: string) => name.normalize("NFKC").toLowerCase();
const MAX_LOG = 5000;
const MAX_SEEN = 2000;
// Refused joins logged per game each minute (EVT-040). Joining needs no token,
// so without a limit anyone with the code could fill the log.
const REFUSED_JOINS_PER_MINUTE = 10;

// One game: its state, players, research log and tick timer. Every change goes
// through act(), admin() or tick(), which apply the rules, log the result
// (EVT-001, EVT-003) and notify onChange so the server can broadcast new
// projections (ARCH-021).
export class GameRoom {
  // Only known right after creating the game; the server keeps just a hash.
  readonly teacherToken: string | null;
  private readonly teacherTokenHash: string;
  state: IdleState;
  version = 1;
  lastActivity = Date.now();
  readonly log: LoggedEvent[] = [];
  // By token hash.
  private readonly players = new Map<string, Player>();
  private readonly contributions = new Map<string, Contribution>();
  // clientActionId -> version it produced, so retries are safe.
  private readonly seen = new Map<string, number>();
  private seq = 0;
  private timer: NodeJS.Timeout | undefined;
  private timerInterval = 0;
  private readonly tickMs: number;
  private readonly onChange: RoomOptions["onChange"];
  private readonly maxPlayers: number;
  private readonly refusedJoins = new RateLimit(
    REFUSED_JOINS_PER_MINUTE,
    60_000,
  );
  // Waiting to be saved.
  private dirty = true;
  private unsaved: LoggedEvent[] = [];

  constructor(
    readonly code: string,
    options: RoomOptions = {},
  ) {
    this.tickMs = options.tickMs ?? TICK_MS;
    this.onChange = options.onChange;
    this.maxPlayers = options.maxPlayers ?? Infinity;
    const saved = options.restore?.game;
    if (saved) {
      this.teacherToken = null;
      this.teacherTokenHash = saved.teacherTokenHash;
      // Saves from before newer fields existed get their defaults.
      this.state = withDefaults(saved.state);
      this.version = saved.version;
      // Rows are logged before the game is saved, so the log can be ahead
      // of a game whose last save was lost. Carry on after its last row so
      // seq stays gapless and new rows aren't dropped as duplicates (EVT-001).
      this.seq = Math.max(saved.seq, options.restore?.log.at(-1)?.seq ?? 0);
      this.lastActivity = saved.lastActivity;
      for (const player of saved.players)
        this.players.set(player.tokenHash, player);
      for (const [id, counts] of Object.entries(saved.contributions)) {
        // Older saves lack the counts added since.
        this.contributions.set(id, { ...emptyContribution(), ...counts });
      }
      // Older saves have no retry keys.
      for (const [key, version] of saved.seen ?? [])
        this.seen.set(key, version);
      this.log.push(...(options.restore?.log ?? []));
      this.dirty = false;
      // An ended game comes back as it was: no new rows, no timer.
      if (this.state.phase !== "ended") this.resumeAfterRestart();
    } else {
      this.teacherToken = newToken();
      this.teacherTokenHash = hashToken(this.teacherToken);
      this.state = createGame(options.cityCount ?? 5, options.mapId);
    }
  }

  // A game that was running when the server stopped comes back paused, so
  // the teacher picks the moment to carry on.
  private resumeAfterRestart() {
    const events: GameEvent[] = [
      { type: "game.restored", payload: { version: this.version } },
    ];
    if (this.state.phase === "running") {
      const paused = reduce(this.state, { kind: "teacher" }, { type: "pause" });
      if (paused.ok) {
        this.state = paused.state;
        events.push(...paused.events);
      }
    }
    this.version += 1;
    this.record(events, "system");
  }

  // Adds a student under a unique display name and puts them in the city with
  // the fewest players. Returns the player and their token, or an error code
  // and message. A closed game says so whatever the name is. Names never go
  // into the log (EVT-008).
  join(rawName: string): { player: Player; token: string } | Refusal {
    // Closed first: a locked, full or ended game says so before it looks at
    // the name, so its refusals can't be used to test which names are in the
    // class (ARCH-099, ARCH-100).
    const closed = this.closedToJoins();
    if (closed) return this.refuseJoin(closed);
    const checked = this.checkName(rawName);
    if ("error" in checked) return this.refuseJoin(checked);
    const token = newToken();
    const player: Player = {
      id: randomUUID(),
      tokenHash: hashToken(token),
      name: checked.name,
      cityId: this.smallestTeam(),
    };
    this.players.set(player.tokenHash, player);
    this.version += 1;
    this.changed(
      this.record(
        [{ type: "player.joined", city: player.cityId, payload: {} }],
        "system",
        player.id,
      ),
    );
    return { player, token };
  }

  // Why nobody new may join now, or null if they may.
  private closedToJoins(): Refusal | null {
    if (this.state.phase === "ended") {
      return { error: "GAME_ENDED", message: "This game has ended." };
    }
    if (this.state.locked) {
      // REQ-109. Students already in the game come back with their token,
      // which a lock doesn't stop.
      return {
        error: "ROOM_LOCKED",
        message: "Your teacher has locked this game. Ask them to let you in.",
      };
    }
    if (this.players.size >= this.maxPlayers) {
      return {
        error: "GAME_FULL",
        message: "This game is full. Check with your teacher.",
      };
    }
    return null;
  }

  // Logs a refused join as a rejected `player.joined` with nothing the
  // student typed, up to the limit per minute (EVT-040), and returns the
  // refusal.
  private refuseJoin(refusal: Refusal): Refusal {
    if (!this.refusedJoins.take("join")) return refusal;
    this.record(
      [{ type: "player.joined", payload: {} }],
      "system",
      undefined,
      refusal.error,
    );
    return refusal;
  }

  // The name as it is stored, or why it can't be one, for a join or a
  // teacher's rename. NFKC, as in the main game, so "𝐀𝐧𝐚" and "Ａｎａ" become
  // "Ana"; the main game's profanity filter (REQ-011); and unique in the game,
  // apart from the student being renamed.
  private checkName(
    rawName: string,
    renaming?: Player,
  ): { name: string } | Refusal<"BAD_NAME" | "NAME_TAKEN"> {
    const name = cleanName(rawName);
    if (!name || !NAME_PATTERN.test(name)) {
      return {
        error: "BAD_NAME",
        message: "Use 2–24 letters, numbers or spaces.",
      };
    }
    if (isProfane(name)) {
      return { error: "BAD_NAME", message: "Please pick another name." };
    }
    const folded = foldName(name);
    const taken = [...this.players.values()].some(
      (player) => player !== renaming && foldName(player.name) === folded,
    );
    if (taken) {
      return {
        error: "NAME_TAKEN",
        message: "Someone already has that name. Try another.",
      };
    }
    return { name };
  }

  // New players join the city with the fewest players.
  private smallestTeam(): CityId {
    const counts = new Map(this.state.cityIds.map((id) => [id, 0]));
    for (const player of this.players.values()) {
      counts.set(player.cityId, (counts.get(player.cityId) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] ?? "red";
  }

  // True if the token is this game's teacher token.
  isTeacher(token: string | undefined): boolean {
    return Boolean(token) && hashToken(token ?? "") === this.teacherTokenHash;
  }

  // The teacher or student a token belongs to, or null if it belongs to nobody.
  authenticate(token: string): Identity | null {
    if (this.isTeacher(token)) return { kind: "teacher" };
    const player = this.players.get(hashToken(token));
    return player ? { kind: "player", player } : null;
  }

  // Runs one validated action through the rules engine and returns the ack. A
  // repeated clientActionId returns the earlier result instead of running
  // again. Accepted and rejected attempts are both logged (EVT-001, EVT-003).
  act(identity: Identity, clientActionId: string, intent: ClientIntent): Ack {
    this.lastActivity = Date.now();
    if (identity.kind === "projector") {
      return {
        ok: false,
        code: "FORBIDDEN",
        message: "The projector can only watch.",
      };
    }
    const key = `${identity.kind === "player" ? identity.player.id : "teacher"}:${clientActionId}`;
    const earlier = this.seen.get(key);
    if (earlier !== undefined)
      return { ok: true, version: earlier, duplicate: true };

    const actor = actorOf(identity);
    const participantId =
      identity.kind === "player" ? identity.player.id : undefined;
    const attempt = (errorCode: string) =>
      this.record(
        [
          {
            type: intent.type,
            city: actor.kind === "player" ? actor.cityId : undefined,
            payload: { intent },
          },
        ],
        actor.kind,
        participantId,
        errorCode,
      );
    const internal = (why: unknown): Ack => {
      console.error(`Action failed in game ${this.code}:`, why);
      // Logged like any refusal (EVT-003); the state is untouched (ARCH-093).
      attempt("INTERNAL");
      return { ok: false, code: "INTERNAL", message: "Something went wrong." };
    };

    let result: ReturnType<typeof reduce>;
    try {
      result = reduce(this.state, actor, intent);
    } catch (error) {
      return internal(error);
    }

    if (!result.ok) {
      attempt(result.error.code);
      return {
        ok: false,
        code: result.error.code,
        message: result.error.message,
      };
    }

    // The engine's events must match the catalog before anything is kept
    // (EVT-030). A mismatch is a bug: fail the action, change nothing.
    const problem = firstProblem(result.events, "accepted");
    if (problem) return internal(`event outside the catalog: ${problem}`);

    this.state = result.state;
    this.version += 1;
    this.remember(key);
    if (participantId) this.count(participantId, intent.type);
    this.changed(this.record(result.events, actor.kind, participantId));
    this.schedule();
    return { ok: true, version: this.version };
  }

  // A message that didn't parse (ARCH-081), an action or a teacher's roster
  // change. Logged as an attempt (EVT-003, EVT-032) without anything the
  // client sent, so junk can't fill the log.
  reject(identity: Identity, message = "Malformed action."): Ack {
    const reply: Ack = { ok: false, code: "BAD_REQUEST", message };
    if (identity.kind === "projector") return reply;
    this.lastActivity = Date.now();
    const actor = actorOf(identity);
    this.record(
      [
        {
          type: "action.invalid",
          city: actor.kind === "player" ? actor.cityId : undefined,
          payload: {},
        },
      ],
      actor.kind,
      identity.kind === "player" ? identity.player.id : undefined,
      reply.code,
    );
    return reply;
  }

  // Applies a teacher roster change (move, remove or rename a student), logs
  // it and returns the ack. A refused change is logged too, without the name
  // the teacher typed (EVT-039).
  admin(message: AdminMessage): Ack {
    const result = this.rosterChange(message);
    if ("code" in result) {
      const change =
        message.type === "renamePlayer"
          ? { type: message.type, playerId: message.playerId }
          : message;
      this.record(
        [{ type: message.type, payload: { change } }],
        "teacher",
        undefined,
        result.code,
      );
      return { ok: false, ...result };
    }
    this.version += 1;
    this.changed(this.record([result], "teacher"));
    return { ok: true, version: this.version };
  }

  // Makes one roster change and returns its event, or why it was refused
  // with nothing changed.
  private rosterChange(message: AdminMessage):
    | GameEvent
    | {
        code: "NOT_FOUND" | "BAD_REQUEST" | "BAD_NAME" | "NAME_TAKEN";
        message: string;
      } {
    const player = this.playerById(message.playerId);
    if (!player) return { code: "NOT_FOUND", message: "No such player." };
    switch (message.type) {
      case "movePlayer": {
        if (!this.state.cityIds.includes(message.cityId)) {
          return { code: "BAD_REQUEST", message: "No such city." };
        }
        const before = player.cityId;
        player.cityId = message.cityId;
        return {
          type: "teacher.player_moved",
          city: message.cityId,
          payload: { playerId: player.id, before, after: message.cityId },
        };
      }
      case "removePlayer":
        this.players.delete(player.tokenHash);
        // Only the roster shows activity counts, so a removed student's go
        // too; the log keeps what they did.
        this.contributions.delete(player.id);
        return {
          type: "teacher.player_removed",
          city: player.cityId,
          payload: { playerId: player.id, city: player.cityId },
        };
      case "renamePlayer": {
        // REQ-109: the same rules as a name typed to join.
        const checked = this.checkName(message.name, player);
        if ("error" in checked) {
          return { code: checked.error, message: checked.message };
        }
        player.name = checked.name;
        return {
          type: "teacher.player_renamed",
          city: player.cityId,
          payload: { playerId: player.id },
        };
      }
    }
  }

  // Advances the game one production step. Called by the timer while the game
  // is running.
  tick(): void {
    const result = reduce(this.state, { kind: "system" }, { type: "tick" });
    if (!result.ok) {
      this.schedule();
      return;
    }
    const problem = firstProblem(result.events, "accepted");
    if (problem) {
      console.error(
        `Event outside the catalog in game ${this.code}: ${problem}`,
      );
      return;
    }
    this.state = result.state;
    this.version += 1;
    this.changed(this.record(result.events, "system"));
  }

  // Runs the tick timer only while the game is running, at its speed.
  schedule(): void {
    const interval =
      this.state.phase === "running" && this.tickMs > 0
        ? this.tickMs / this.state.speed
        : 0;
    if (interval === this.timerInterval) return;
    this.stop();
    if (interval) {
      this.timer = setInterval(() => this.tick(), interval);
      this.timerInterval = interval;
    }
  }

  // Stops the tick timer.
  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.timerInterval = 0;
  }

  // The student with this id, or undefined if they were removed.
  playerById(id: string): Player | undefined {
    return [...this.players.values()].find((player) => player.id === id);
  }

  // Every student with their city and what they have done, for the teacher.
  roster(): RosterEntry[] {
    return [...this.players.values()].map((player) => ({
      playerId: player.id,
      name: player.name,
      cityId: player.cityId,
      contribution: this.contributions.get(player.id) ?? emptyContribution(),
    }));
  }

  private count(participantId: string, type: string) {
    const key = CONTRIBUTION_KEYS[type];
    if (!key) return;
    const counts = this.contributions.get(participantId) ?? emptyContribution();
    counts[key] += 1;
    this.contributions.set(participantId, counts);
  }

  // The full state this viewer may see, at the current version (ARCH-021,
  // REQ-108).
  projectionFor(identity: Identity): Projection {
    const audience =
      identity.kind === "player"
        ? {
            kind: "player" as const,
            cityId: identity.player.cityId,
            playerId: identity.player.id,
            name: identity.player.name,
          }
        : { kind: identity.kind };
    return project(this.state, audience, this.version, this.roster());
  }

  // Events a given audience may see: their own city's and game-wide ones,
  // as eventFor() shapes them. Refused joins are left out, so they can't push
  // what happened in the game off a teacher's list (EVT-040).
  visibleLog(identity: Identity, limit = 50): LoggedEvent[] {
    return this.log
      .filter((row) => canSee(identity, row) && !isRefusedJoin(row))
      .slice(-limit)
      .map((row) => this.eventFor(identity, row));
  }

  // A log row as one viewer receives it. The stored row keeps everything
  // (EVT-004); other cities' holdings go only to the teacher (REQ-108), and
  // the actor's name and id only to the teacher or the actor's own team
  // (EVT-033).
  eventFor(identity: Identity, event: LoggedEvent): LoggedEvent {
    let shaped = event;
    if (identity.kind !== "teacher" && event.type === "trade.accepted") {
      const { fromBefore: _from, toBefore: _to, ...payload } = event.payload;
      shaped = { ...event, payload };
    }
    const actor = event.participantId
      ? this.playerById(event.participantId)
      : undefined;
    const named =
      actor &&
      (identity.kind === "teacher" ||
        (event.city !== undefined && actor.cityId === event.city));
    if (named) return { ...shaped, actorName: actor.name };
    if (identity.kind === "teacher") return shaped;
    // A shared project finished by another city's student, for example.
    const { participantId: _id, ...anonymous } = shaped;
    return anonymous;
  }

  // The seq of the newest row logged, 0 before any.
  get lastSeq(): number {
    return this.seq;
  }

  // Everything needed to bring this game back after a restart.
  snapshot(): SavedGame {
    return {
      code: this.code,
      state: this.state,
      version: this.version,
      teacherTokenHash: this.teacherTokenHash,
      players: [...this.players.values()],
      contributions: Object.fromEntries(this.contributions),
      seq: this.seq,
      lastActivity: this.lastActivity,
      seen: [...this.seen],
    };
  }

  // What changed since the last save, or null if nothing did.
  takeUnsaved(): { game: SavedGame; events: LoggedEvent[] } | null {
    if (!this.dirty) return null;
    this.dirty = false;
    return { game: this.snapshot(), events: this.unsaved.splice(0) };
  }

  // Puts back rows a failed save took, ahead of anything logged since, so
  // the next save retries them.
  restoreUnsaved(events: LoggedEvent[]): void {
    this.unsaved.unshift(...events);
    this.dirty = true;
  }

  private record(
    events: GameEvent[],
    actor: LoggedEvent["actor"],
    participantId?: string,
    errorCode?: string,
  ): LoggedEvent[] {
    const outcome: LoggedEvent["outcome"] = errorCode ? "rejected" : "accepted";
    const problem = firstProblem(events, outcome);
    if (problem) throw new Error(`Event outside the catalog: ${problem}`);
    const at = Date.now();
    const rows = events.map((event) => ({
      ...event,
      seq: ++this.seq,
      tick: this.state.tick,
      at,
      actor,
      participantId,
      outcome,
      errorCode,
      schemaVersion: SCHEMA_VERSION,
    }));
    this.log.push(...rows);
    if (this.log.length > MAX_LOG)
      this.log.splice(0, this.log.length - MAX_LOG);
    this.unsaved.push(...rows);
    this.dirty = true;
    return rows;
  }

  private remember(key: string) {
    this.seen.set(key, this.version);
    if (this.seen.size > MAX_SEEN) {
      const oldest = this.seen.keys().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
  }

  private changed(events: LoggedEvent[]) {
    this.dirty = true;
    this.onChange?.(this, events);
  }
}

// Whether a viewer may receive an event: the teacher gets every row; others
// get accepted rows for their own city or the whole game.
export function canSee(identity: Identity, event: LoggedEvent): boolean {
  if (identity.kind === "teacher") return true;
  if (event.outcome === "rejected") return false;
  return (
    !event.city ||
    (identity.kind === "player" && event.city === identity.player.cityId)
  );
}

function isRefusedJoin(row: LoggedEvent): boolean {
  return row.type === "player.joined" && row.outcome === "rejected";
}

function actorOf(identity: Identity & { kind: "teacher" | "player" }): Actor {
  return identity.kind === "player"
    ? {
        kind: "player",
        cityId: identity.player.cityId,
        participantId: identity.player.id,
      }
    : { kind: "teacher" };
}

// The first event that doesn't match the catalog, described, or null.
function firstProblem(
  events: GameEvent[],
  outcome: LoggedEvent["outcome"],
): string | null {
  for (const event of events) {
    const problem = catalogProblem(event, outcome);
    if (problem) return problem;
  }
  return null;
}
