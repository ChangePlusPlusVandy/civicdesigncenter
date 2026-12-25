// The idle-builder sandbox: games in memory while they're played, saved to
// the database (see store.ts) so they survive restarts, a small REST API to
// create and join them, and a Socket.IO namespace for play.

import { randomInt } from "node:crypto";
import type { Server as HttpServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import express, { type Router } from "express";
import { Server as SocketServer, type Socket } from "socket.io";
import {
  CLIENT_EVENTS,
  MAP_IDS,
  SANDBOX_NAMESPACE,
  SERVER_EVENTS,
  type Ack,
  type CreateGameResponse,
  type GameInfoResponse,
  type JoinResponse,
  type LoggedEvent,
  type MapId,
} from "@cs/idle";
import { normalizeRoomCode } from "@cs/shared";
import type { OriginCheck } from "../cors.ts";
import { RateLimit, clientKey } from "../rate-limit.ts";
import { GameRoom, canSee, type Identity } from "./room.ts";
import {
  EXPORT_KINDS,
  exportCsv,
  exportJson,
  logJson,
  type ExportKind,
} from "./export.ts";
import { eachEvent, MemoryStore, type GameStore } from "./store.ts";
import { parseAction, parseAdmin } from "./validate.ts";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const IDLE_ROOM_MS = 12 * 60 * 60 * 1000;
const SAVE_EVERY_MS = 1000;
const RESTORED_LOG = 5000;
// Rows per INSERT: two parameters each, well under Postgres's 65,535.
const SAVE_BATCH = 1000;
// The largest real message is a reflection of a few hundred characters.
const MAX_MESSAGE_BYTES = 16 * 1024;

const MINUTE = 60_000;

// What one client may use, so the sandbox can't crowd out the classroom game
// that shares the process. A real class stays far below each one.
export interface SandboxLimits {
  // New games per IP address per minute (ARCH-097).
  createsPerMinute: number;
  // Join requests per IP address per minute; a school is often one address
  // (ARCH-097).
  joinsPerMinute: number;
  // Games held at once on this server, ended ones included (ARCH-098).
  maxRooms: number;
  // Games one IP address may hold at once, so one client can't fill the
  // server (ARCH-098).
  maxRoomsPerClient: number;
  // Students in one game (ARCH-099).
  maxPlayersPerRoom: number;
}

export const SANDBOX_LIMITS: SandboxLimits = {
  createsPerMinute: 10,
  joinsPerMinute: 120,
  maxRooms: 200,
  maxRoomsPerClient: 20,
  maxPlayersPerRoom: 60,
};

// Settings for a sandbox server. Tests set tickMs to 0 and tick by hand.
export interface SandboxOptions {
  tickMs?: number;
  // Where games are saved. Defaults to memory (nothing survives a restart).
  store?: GameStore;
  // Overrides for SANDBOX_LIMITS, for tests.
  limits?: Partial<SandboxLimits>;
  // The clock the rate limits use, for tests.
  now?: () => number;
}

interface SocketData {
  room: GameRoom;
  identity: Identity;
}

// Every sandbox game on this server: creates, finds and saves rooms, serves the
// REST API (router) and the Socket.IO namespace (attach).
export class Sandbox {
  readonly rooms = new Map<string, GameRoom>();
  private io: SocketServer | undefined;
  private readonly store: GameStore;
  private readonly saver: NodeJS.Timeout;
  private saving: Promise<void> = Promise.resolve();
  readonly limits: SandboxLimits;
  private readonly creates: RateLimit;
  private readonly joins: RateLimit;
  // Who created each game this process made: join code -> client key. Kept
  // in memory only, never saved with the game, so games restored after a
  // restart count against nobody.
  private readonly creators = new Map<string, string>();
  // Swept games whose last save failed, retried by the next save.
  private readonly sweptUnsaved = new Set<GameRoom>();

  constructor(private readonly options: SandboxOptions = {}) {
    this.store = options.store ?? new MemoryStore();
    this.limits = { ...SANDBOX_LIMITS, ...options.limits };
    this.creates = new RateLimit(
      this.limits.createsPerMinute,
      MINUTE,
      options.now,
    );
    this.joins = new RateLimit(this.limits.joinsPerMinute, MINUTE, options.now);
    this.saver = setInterval(() => void this.save(), SAVE_EVERY_MS);
    this.saver.unref();
  }

  // Opens the store and brings back every game played in the last 12 hours,
  // ended ones too, so the teacher can still read the log and download it.
  static async open(options: SandboxOptions = {}): Promise<Sandbox> {
    const sandbox = new Sandbox(options);
    await sandbox.store.init();
    for (const game of await sandbox.store.loadGames(
      Date.now() - IDLE_ROOM_MS,
    )) {
      const log = await sandbox.store.loadEvents(game.code, RESTORED_LOG);
      sandbox.rooms.set(
        game.code,
        new GameRoom(game.code, {
          tickMs: options.tickMs,
          maxPlayers: sandbox.limits.maxPlayersPerRoom,
          restore: { game, log },
          onChange: (changed, events) => sandbox.broadcast(changed, events),
        }),
      );
    }
    return sandbox;
  }

  // Writes every changed game and its new log rows. One save at a time.
  save(): Promise<void> {
    return this.queueSave([...this.rooms.values(), ...this.sweptUnsaved]);
  }

  private queueSave(rooms: GameRoom[]): Promise<void> {
    this.saving = this.saving.then(async () => {
      for (const room of rooms) {
        const unsaved = room.takeUnsaved();
        if (!unsaved) {
          this.sweptUnsaved.delete(room);
          continue;
        }
        try {
          // Log rows first, then the game: a game saved ahead of its log
          // would come back after a crash with a gap in seq (EVT-001) and
          // skip retries of actions whose rows were lost (ARCH-094). Rows
          // already written are ignored on a retry.
          for (let i = 0; i < unsaved.events.length; i += SAVE_BATCH) {
            await this.store.appendEvents(
              room.code,
              unsaved.events.slice(i, i + SAVE_BATCH),
            );
          }
          await this.store.saveGame(unsaved.game);
          this.sweptUnsaved.delete(room);
        } catch (error) {
          // Retried on the next save. Rows already written are skipped then
          // (ON CONFLICT DO NOTHING), so nothing is lost or doubled.
          room.restoreUnsaved(unsaved.events);
          // A swept game is no longer in rooms; keep it until it saves.
          if (this.rooms.get(room.code) !== room) this.sweptUnsaved.add(room);
          console.error(`Couldn't save game ${room.code}`, error);
        }
      }
    });
    return this.saving;
  }

  // Starts a new game in the lobby with a fresh join code and returns its room.
  // Sweeps out idle rooms first.
  async create(cityCount?: number, mapId?: MapId): Promise<GameRoom> {
    this.sweep();
    return this.open(await this.freshCode(), cityCount, mapId);
  }

  // A join code no game in memory holds and no saved game ever used. A saved
  // game keeps its row and research log after it is swept, and both are keyed
  // by code, so reusing its code would mix two classes' data. Open the room
  // in the same tick, before another create can take the code.
  private async freshCode(): Promise<string> {
    for (;;) {
      const code = Array.from(
        { length: 5 },
        () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
      ).join("");
      if (this.taken(code)) continue;
      let stored = false;
      try {
        stored = await this.store.hasGame(code);
      } catch (error) {
        // With the database away, games can still start; the chance that
        // the code belonged to a saved game is tiny.
        console.error(`Couldn't check join code ${code}`, error);
      }
      // Another create may have taken the code while the store answered.
      if (!stored && !this.taken(code)) return code;
    }
  }

  private taken(code: string): boolean {
    return this.rooms.has(code) || this.awaitingSave(code);
  }

  private open(code: string, cityCount?: number, mapId?: MapId): GameRoom {
    const room = new GameRoom(code, {
      cityCount,
      mapId,
      tickMs: this.options.tickMs,
      maxPlayers: this.limits.maxPlayersPerRoom,
      onChange: (changed, events) => this.broadcast(changed, events),
    });
    this.rooms.set(code, room);
    return room;
  }

  // True while a swept game with this code still has changes to save. A new
  // game with its code would have its row overwritten by that save.
  private awaitingSave(code: string): boolean {
    for (const room of this.sweptUnsaved) if (room.code === code) return true;
    return false;
  }

  // The room for a join code, in any letter case, or undefined if there is
  // none.
  get(code: unknown): GameRoom | undefined {
    const normalized = normalizeRoomCode(
      typeof code === "string" ? code : undefined,
    );
    return normalized ? this.rooms.get(normalized) : undefined;
  }

  // True when the server holds as many games as it may (ARCH-098), after
  // sweeping out idle ones.
  full(): boolean {
    this.sweep();
    return this.rooms.size >= this.limits.maxRooms;
  }

  // How many games this client created that the server still holds, after
  // sweeping out idle ones (ARCH-098).
  private heldBy(client: string): number {
    this.sweep();
    let held = 0;
    for (const creator of this.creators.values())
      if (creator === client) held += 1;
    return held;
  }

  // Ends rooms nobody has touched in 12 hours and nobody is connected to
  // (ARCH-098).
  // A connected room stays: its sockets hold it, and changes made through
  // them must keep being saved. A swept room's last changes are saved first.
  private sweep() {
    const cutoff = Date.now() - IDLE_ROOM_MS;
    const nsp = this.io?.of(SANDBOX_NAMESPACE);
    const swept: GameRoom[] = [];
    for (const [code, room] of this.rooms) {
      if (room.lastActivity >= cutoff) continue;
      if (nsp?.adapter.rooms.get(code)?.size) continue;
      room.stop();
      this.rooms.delete(code);
      this.creators.delete(code);
      swept.push(room);
      // Held until its save succeeds, so its code isn't handed out again.
      this.sweptUnsaved.add(room);
    }
    if (swept.length) void this.queueSave(swept);
  }

  // Saves everything, then stops. Call before the process exits.
  async close(): Promise<void> {
    clearInterval(this.saver);
    for (const room of this.rooms.values()) room.stop();
    await this.save();
    await this.store.close();
    void this.io?.close();
  }

  // REST routes, mounted at /api/sandbox: create, look up and join games, plus
  // the teacher's log and exports.
  router(): Router {
    const router = express.Router();

    router.post("/games", async (req, res) => {
      const client = clientKey(req.ip ?? "");
      if (!this.creates.take(client)) {
        res.status(429).json(TOO_MANY);
        return;
      }
      const cityCount = Number(req.body?.cityCount ?? 5);
      if (!Number.isInteger(cityCount) || cityCount < 2 || cityCount > 5) {
        res
          .status(400)
          .json({ error: "BAD_REQUEST", message: "Pick 2 to 5 cities." });
        return;
      }
      const mapId = req.body?.mapId ?? "classic";
      if (!MAP_IDS.includes(mapId)) {
        res.status(400).json({ error: "BAD_REQUEST", message: "Pick a map." });
        return;
      }
      // Drawn before the limit checks so nothing awaits between them and
      // opening the room.
      const code = await this.freshCode();
      if (this.full()) {
        res.status(503).json({
          error: "SERVER_FULL",
          message: "The server has too many games right now. Try again later.",
        });
        return;
      }
      if (this.heldBy(client) >= this.limits.maxRoomsPerClient) {
        // ARCH-098: a slot frees only when a game is swept after 12 idle
        // hours, and ended games count, so "wait a minute" would mislead.
        res.status(429).json({
          error: "TOO_MANY_TRIES",
          message: `This network already has ${this.limits.maxRoomsPerClient} games on the server, ended ones included. Reuse one, or try again later.`,
        });
        return;
      }
      const room = this.open(code, cityCount, mapId);
      this.creators.set(room.code, client);
      const body: CreateGameResponse = {
        code: room.code,
        teacherToken: room.teacherToken ?? "",
      };
      res.status(201).json(body);
    });

    router.get("/games/:code", (req, res) => {
      const room = this.get(req.params.code);
      if (!room) {
        res
          .status(404)
          .json({ error: "NO_GAME", message: "No game has that code." });
        return;
      }
      const body: GameInfoResponse = {
        code: room.code,
        mapId: room.state.mapId,
        phase: room.state.phase,
        cities: room.state.cityIds,
      };
      res.json(body);
    });

    router.post("/games/:code/join", (req, res) => {
      if (!this.joins.take(clientKey(req.ip ?? ""))) {
        res.status(429).json(TOO_MANY);
        return;
      }
      const room = this.get(req.params.code);
      if (!room) {
        res.status(404).json({
          error: "NO_GAME",
          message: "No game has that code. Check with your teacher.",
        });
        return;
      }
      const joined = room.join(String(req.body?.name ?? ""));
      if ("error" in joined) {
        const status =
          joined.error === "ROOM_LOCKED"
            ? 403
            : ["NAME_TAKEN", "GAME_FULL"].includes(joined.error)
              ? 409
              : 400;
        res.status(status).json(joined);
        return;
      }
      const body: JoinResponse = {
        code: room.code,
        token: joined.token,
        playerId: joined.player.id,
        name: joined.player.name,
        cityId: joined.player.cityId,
      };
      res.status(201).json(body);
    });

    // The full research log, for the teacher, straight from the database.
    router.get("/games/:code/log", async (req, res) => {
      const room = this.teacherRoom(req);
      if (!room) {
        res
          .status(404)
          .json({ error: "NO_GAME", message: "No game, or not your game." });
        return;
      }
      await this.save();
      const upTo = room.lastSeq;
      res.set("Content-Type", "application/json; charset=utf-8");
      await pipeline(
        Readable.from(logJson(eachEvent(this.store, room.code, upTo))),
        res,
      );
    });

    // Teacher downloads: CSVs for spreadsheets, or everything as JSON.
    router.get("/games/:code/export/:kind", async (req, res) => {
      const room = this.teacherRoom(req);
      const kind = req.params.kind;
      if (!room) {
        res
          .status(404)
          .json({ error: "NO_GAME", message: "No game, or not your game." });
        return;
      }
      await this.save();
      // The log is read from the database a page at a time and written as it
      // comes, up to the last row logged when the download started, so a long
      // game's log is never held whole.
      const upTo = room.lastSeq;
      const events = () => eachEvent(this.store, room.code, upTo);
      const roster = room.roster();
      if (kind === "all.json") {
        res
          .set("Content-Type", "application/json; charset=utf-8")
          .attachment(`citysettlers-${room.code}.json`);
        const fields = {
          code: room.code,
          exportedAt: new Date().toISOString(),
          state: room.state,
          roster,
        };
        await pipeline(Readable.from(exportJson(fields, events())), res);
        return;
      }
      const csvKind = kind.replace(/\.csv$/, "");
      if (!EXPORT_KINDS.includes(csvKind as ExportKind)) {
        res
          .status(404)
          .json({ error: "NOT_FOUND", message: "Unknown export." });
        return;
      }
      res
        .set("Content-Type", "text/csv; charset=utf-8")
        .attachment(`citysettlers-${room.code}-${csvKind}.csv`);
      await pipeline(
        Readable.from(
          exportCsv(
            csvKind as ExportKind,
            room.state,
            roster,
            csvKind === "events" ? events() : [],
          ),
        ),
        res,
      );
    });

    return router;
  }

  private teacherRoom(req: express.Request): GameRoom | undefined {
    const room = this.get(req.params.code);
    const token = req.get("authorization")?.replace(/^Bearer /, "");
    return room?.isTeacher(token) ? room : undefined;
  }

  // Starts Socket.IO on the HTTP server and returns it. Each connection
  // authenticates with a token (or as the projector), gets its projection and
  // recent events, then sends actions and admin messages. Every message is
  // validated before use (ARCH-081).
  attach(
    server: HttpServer,
    isAllowedOrigin: OriginCheck = () => false,
  ): SocketServer {
    this.io = new SocketServer(server, {
      // Usually the same origin (or proxied by Vite); ARCH-062 otherwise.
      cors: {
        origin: (origin, done) =>
          done(null, origin !== undefined && isAllowedOrigin(origin)),
        // The main game's teacher sockets send a session cookie.
        credentials: true,
      },
      // Projections repeat a lot between ticks, so they compress well.
      perMessageDeflate: { threshold: 1024 },
      // Caps what one client can send, so junk can't fill memory.
      maxHttpBufferSize: MAX_MESSAGE_BYTES,
    });
    const nsp = this.io.of(SANDBOX_NAMESPACE);

    nsp.use((socket, next) => {
      const auth = socket.handshake.auth as Record<string, unknown>;
      const room = this.get(auth.code);
      if (!room) return next(new Error("NO_GAME"));
      const identity: Identity | null =
        auth.role === "projector"
          ? { kind: "projector" }
          : room.authenticate(String(auth.token ?? ""));
      if (!identity) return next(new Error("BAD_TOKEN"));
      (socket.data as SocketData) = { room, identity };
      next();
    });

    nsp.on("connection", (socket: Socket) => {
      const { room, identity } = socket.data as SocketData;
      void socket.join(room.code);
      socket.emit(SERVER_EVENTS.state, room.projectionFor(identity));
      socket.emit(SERVER_EVENTS.events, room.visibleLog(identity));

      socket.on(CLIENT_EVENTS.action, (raw: unknown, ack?: unknown) => {
        const reply = guarded(room, () => {
          const current = currentIdentity(room, identity);
          if (!current) {
            return {
              ok: false,
              code: "FORBIDDEN",
              message: "You were removed from this game.",
            };
          }
          const message = parseAction(raw);
          if (!message) return room.reject(current);
          return room.act(current, message.clientActionId, message.intent);
        });
        if (typeof ack === "function") ack(reply);
      });

      socket.on(CLIENT_EVENTS.admin, (raw: unknown, ack?: unknown) => {
        const reply = guarded(room, (): Ack => {
          if (identity.kind !== "teacher") {
            return {
              ok: false,
              code: "FORBIDDEN",
              message: "Only the teacher can do that.",
            };
          }
          const message = parseAdmin(raw);
          return message
            ? room.admin(message)
            : room.reject(identity, "Malformed change.");
        });
        if (typeof ack === "function") ack(reply);
      });
    });

    return this.io;
  }

  // Sends every connected client its full projection after a change.
  private broadcast(room: GameRoom, events: LoggedEvent[]) {
    const nsp = this.io?.of(SANDBOX_NAMESPACE);
    if (!nsp) return;
    for (const id of nsp.adapter.rooms.get(room.code) ?? []) {
      const socket = nsp.sockets.get(id);
      if (!socket) continue;
      const data = socket.data as SocketData;
      const identity = currentIdentity(room, data.identity);
      if (!identity) {
        socket.disconnect(true);
        continue;
      }
      socket.emit(SERVER_EVENTS.state, room.projectionFor(identity));
      const visible = events
        .filter((event) => canSee(identity, event))
        .map((event) => room.eventFor(identity, event));
      if (visible.length) socket.emit(SERVER_EVENTS.events, visible);
    }
  }
}

const TOO_MANY = {
  error: "TOO_MANY_TRIES",
  message: "Too many tries. Wait a minute, then try again.",
};

// Re-reads the player so roster changes (moved to another city, removed)
// apply immediately. Null once the player has been removed.
function currentIdentity(room: GameRoom, identity: Identity): Identity | null {
  if (identity.kind !== "player") return identity;
  const player = room.playerById(identity.player.id);
  return player ? { kind: "player", player } : null;
}

// Socket.IO doesn't catch errors thrown in handlers, so one would end the
// process and every class's game. A bug fails just that action instead.
function guarded(room: GameRoom, handle: () => Ack): Ack {
  try {
    return handle();
  } catch (error) {
    console.error(`Action failed in game ${room.code}`, error);
    return { ok: false, code: "INTERNAL", message: "Something went wrong." };
  }
}
