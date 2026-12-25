// A live connection to a game (ARCHITECTURE §5). Holds the scenario, the
// newest projection and the room details; ignores older versions (ARCH-022);
// sends intents with a clientActionId and resolves with the ack (ARCH-016).
// An action whose ack never came keeps its id for a retry (ARCH-039).

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { Projection } from "@cs/engine";
import {
  GAME_SOCKET_EVENTS,
  type ActionMessage,
  type ActionReply,
  type ClientIntent,
  type GameSocketAuth,
  type ProjectorSocketAuth,
  type RoomInfo,
  type Scenario,
  type StateMessage,
  type TeacherSocketAuth,
} from "@cs/shared";
import { closedError, PendingActions } from "./pendingActions";
import { API_BASE_URL } from "@/lib/api";
import { createRetry } from "@/lib/retry";

export type RoomAuth = GameSocketAuth | ProjectorSocketAuth | TeacherSocketAuth;

export type Send = (intent: ClientIntent) => Promise<ActionReply>;

export type Live<P extends Projection> = {
  scenario: Scenario;
  state: P;
  room: RoomInfo;
  version: number;
};

export type RoomConnection<P extends Projection> = {
  // Null until the first state arrives.
  live: Live<P> | null;
  connected: boolean;
  // A connect_error code (ARCH-026), or null. When the server closed this
  // seat, its reason (ARCH-038): "KICKED", "SEAT_RESET", or "REPLACED" for a
  // re-join elsewhere or no reason given.
  error: string | null;
  send: Send;
};

// crypto.randomUUID needs a secure context; plain-http LAN servers lack one.
function actionId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

// Sends one action; a missing ack within 5 s, or a disconnect before it,
// answers TIMEOUT.
function emitAction(
  socket: Socket,
  message: ActionMessage,
  done: (reply: ActionReply) => void,
) {
  socket
    .timeout(5000)
    .emit(
      GAME_SOCKET_EVENTS.action,
      message,
      (err: Error | null, reply: ActionReply) =>
        done(err ? { ok: false, code: "TIMEOUT" } : reply),
    );
}

// `auth` must be stable between renders (useMemo): a new object reconnects.
export function useRoom<P extends Projection>(
  auth: RoomAuth | null,
): RoomConnection<P> {
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [latest, setLatest] = useState<StateMessage<P> | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const pendingRef = useRef<PendingActions | null>(null);

  useEffect(() => {
    if (!auth) return;
    // Ids are per participant (ARCH-012): a new seat starts afresh.
    const pending = new PendingActions(actionId);
    pendingRef.current = pending;
    const options = { auth, withCredentials: true };
    const socket = API_BASE_URL ? io(API_BASE_URL, options) : io(options);
    socketRef.current = socket;
    const retry = createRetry(() => socket.connect());
    let held = -1;

    socket.on(GAME_SOCKET_EVENTS.scenario, setScenario);
    socket.on(GAME_SOCKET_EVENTS.state, (message: StateMessage<P>) => {
      if (message.version < held) return; // ARCH-022
      held = message.version;
      setLatest(message);
    });
    socket.on("connect", () => {
      retry.connected();
      setConnected(true);
      setError(null);
    });
    // ARCH-039: once back, resend the actions a disconnect cut off, with
    // their ids, so the server applies each at most once.
    socket.on("connect", () => {
      for (const message of pending.toResend()) {
        emitAction(socket, message, (reply) => pending.settle(message, reply));
      }
    });
    let closed: unknown = null;
    socket.on(GAME_SOCKET_EVENTS.closed, (message: unknown) => {
      closed = message;
    });
    socket.on("disconnect", (reason) => {
      setConnected(false);
      if (reason === "io server disconnect") setError(closedError(closed));
    });
    socket.on("connect_error", (e) => {
      setError(e.message);
      // A refused credential stays refused; stop retrying (ARCH-026).
      if (e.message === "UNAUTHORIZED") socket.disconnect();
      // Any other refusal may pass, but socket.io won't retry it (REQ-105).
      else if (!socket.active) retry.refused();
    });

    return () => {
      retry.stop();
      socket.disconnect();
      socketRef.current = null;
      setScenario(null);
      setLatest(null);
      setConnected(false);
      setError(null);
    };
  }, [auth]);

  const send = useCallback<Send>(
    (intent) =>
      new Promise((resolve) => {
        const socket = socketRef.current;
        const pending = pendingRef.current;
        if (!socket?.connected || !pending) {
          resolve({ ok: false, code: "OFFLINE" });
          return;
        }
        const message = pending.message(intent);
        emitAction(socket, message, (reply) => {
          // Not connected now: a disconnect, not the clock, ended the wait.
          pending.settle(message, reply, !socket.connected);
          resolve(reply);
        });
      }),
    [],
  );

  return {
    live: scenario && latest ? { scenario, ...latest } : null,
    connected,
    error,
    send,
  };
}
