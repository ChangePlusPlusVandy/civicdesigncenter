import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export const newToken = () => randomBytes(24).toString("base64url");

// ARCH-030. Four digits are guessed in a moment from a plain or salted hash, so the hash is keyed with
//   SESSION_SECRET, which is not in the database. The participant id makes equal PINs hash differently.
// Changing SESSION_SECRET invalidates every PIN; the teacher's resetSeat issues a new one.
export const hashPin = (secret: string, participantId: string, pin: string) =>
  createHmac("sha256", secret)
    .update(`pin:${participantId}:${pin}`)
    .digest("hex");

const OFFENSIVE_PINS = new Set(["1488", "6969"]);

// A random PIN nobody would try first: not four equal digits, not a run up or down.
export function newPin(): string {
  for (;;) {
    const pin = String(randomInt(10_000)).padStart(4, "0");
    if (!isWeakPin(pin)) return pin;
  }
}

export function isWeakPin(pin: string): boolean {
  const digits = [...pin].map(Number);
  const steps = digits.slice(1).map((d, i) => d - digits[i]!);
  const step = steps[0]!;
  return (
    OFFENSIVE_PINS.has(pin) ||
    (Math.abs(step) <= 1 && steps.every((s) => s === step))
  );
}

// Constant-time comparison; hashing first makes the lengths equal.
export function secretMatches(given: string, expected: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(given), digest(expected));
}
