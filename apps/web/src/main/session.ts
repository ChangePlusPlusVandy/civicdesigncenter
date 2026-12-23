import type { JoinGameResponse } from "@cs/shared";

// The seat this browser holds in a game (ARCH-032). The PIN is kept so the
// student can look it up and use it on another device.
export type Seat = JoinGameResponse;

const key = (code: string) => `citysettlers:seat:${code}`;

export function saveSeat(seat: Seat): void {
  try {
    localStorage.setItem(key(seat.roomCode), JSON.stringify(seat));
  } catch {
    // Blocked storage: the game works until a refresh.
  }
}

export function loadSeat(code: string): Seat | null {
  try {
    const raw = localStorage.getItem(key(code));
    return raw ? (JSON.parse(raw) as Seat) : null;
  } catch {
    return null;
  }
}

export function clearSeat(code: string): void {
  try {
    localStorage.removeItem(key(code));
  } catch {
    // Nothing to clear.
  }
}
