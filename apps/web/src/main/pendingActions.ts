// Actions whose ack never came (ARCH-012, ARCH-039). Such an action may or
// may not have reached the server, so it keeps its clientActionId until an
// answer arrives: the student's retry of the same action, and one automatic
// resend after a reconnect, carry the same id, and the server answers with
// the original result instead of applying the action twice. The hold is short:
// later, the same intent is a new wish, not a retry.

import {
  SOCKET_CLOSE_REASONS,
  type ActionMessage,
  type ActionReply,
  type ClientIntent,
  type SocketCloseReason,
} from "@cs/shared";

// The most actions held at once; the oldest is dropped first. A student
// rarely has more than a few in flight.
const MAX_HELD = 20;

// How long an id is held. A server restart or a Wi-Fi drop fits; a laptop
// that slept does not, so it never resends old actions into a later phase.
export const HOLD_MS = 30_000;

type Held = {
  message: ActionMessage;
  resent: boolean;
  cut: boolean;
  since: number;
};

export class PendingActions {
  // By intent, oldest first.
  private readonly held = new Map<string, Held>();

  constructor(
    private readonly newId: () => string,
    private readonly now: () => number = Date.now,
  ) {}

  // The message to send for `intent`: the held one if an earlier try of the
  // same intent got no answer, else one with a new id.
  message(intent: ClientIntent): ActionMessage {
    this.dropExpired();
    const held = this.held.get(key(intent));
    return held?.message ?? { ...intent, clientActionId: this.newId() };
  }

  // Records what came back for `message`. Only TIMEOUT leaves the outcome
  // unknown. `cut` is true when a disconnect, not the clock, ended the wait:
  // only then is the action resent on reconnect.
  settle(message: ActionMessage, reply: ActionReply, cut = false): void {
    // Its ack carries the new PIN only once, so a retry must reset again.
    if (message.type === "resetSeat") return;
    const k = key(message);
    const held = this.held.get(k);
    if (held && held.message.clientActionId !== message.clientActionId) return;
    if (reply.ok || reply.code !== "TIMEOUT") {
      this.held.delete(k);
      return;
    }
    if (held) {
      held.cut ||= cut;
      return;
    }
    this.held.set(k, { message, resent: false, cut, since: this.now() });
    if (this.held.size > MAX_HELD) {
      this.held.delete(this.held.keys().next().value!);
    }
  }

  // After a reconnect: the actions a disconnect cut off, oldest first, each
  // returned only once. They stay held until an answer arrives.
  toResend(): ActionMessage[] {
    this.dropExpired();
    const out: ActionMessage[] = [];
    for (const held of this.held.values()) {
      if (!held.cut || held.resent) continue;
      held.resent = true;
      out.push(held.message);
    }
    return out;
  }

  private dropExpired(): void {
    for (const [k, { since }] of this.held) {
      if (this.now() - since > HOLD_MS) this.held.delete(k);
    }
  }
}

// The same intent with any id has the same key.
function key({ type, payload }: ClientIntent | ActionMessage): string {
  return JSON.stringify({ type, payload });
}

// The error a server-closed connection shows (ARCH-038): the reason the
// server sent just before closing it, or REPLACED if none came.
export function closedError(message: unknown): SocketCloseReason {
  const reason = (message as { reason?: unknown } | null)?.reason;
  return SOCKET_CLOSE_REASONS.find((r) => r === reason) ?? "REPLACED";
}
