import { isIPv6 } from "node:net";

// Allows `max` takes per key in each window. Kept in memory: a restart
// forgives everyone, and there is one server process per game (ARCH-011).
export class RateLimit {
  private readonly windows = new Map<string, { used: number; ends: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    // Bounds the memory a flood of made-up keys can take.
    private readonly maxKeys = 10_000,
  ) {}

  // Counts one use; false when the key has none left.
  take(key: string): boolean {
    const now = this.now();
    let window = this.windows.get(key);
    if (!window || window.ends <= now) {
      this.windows.delete(key);
      if (this.windows.size >= this.maxKeys) this.makeRoom(now);
      window = { used: 0, ends: now + this.windowMs };
      this.windows.set(key, window);
    }
    window.used++;
    return window.used <= this.max;
  }

  // Gives a use back, for a limit that counts only failures.
  giveBack(key: string) {
    const window = this.windows.get(key);
    if (window) window.used--;
  }

  private makeRoom(now: number) {
    for (const [key, window] of this.windows) {
      if (window.ends <= now) this.windows.delete(key);
    }
    // Still full: the oldest window goes. A Map keeps insertion order.
    if (this.windows.size >= this.maxKeys) {
      const [oldest] = this.windows.keys();
      if (oldest !== undefined) this.windows.delete(oldest);
    }
  }
}

// The rate-limit key for a client address. One home or school connection
// usually holds a whole IPv6 /64, so those addresses share a key; an
// IPv4-mapped address counts as its IPv4 address, however it is spelled.
export function clientKey(ip: string): string {
  const address = ip.toLowerCase().split("%")[0]!; // drop the zone id
  if (!isIPv6(address)) return ip;
  const groups = expandIPv6(address);
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    const [high = 0, low = 0] = groups.slice(6).map((g) => parseInt(g, 16));
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

// The eight groups of a valid IPv6 address, without leading zeros; a dotted
// IPv4 tail becomes its two groups.
function expandIPv6(address: string): string[] {
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(address);
  const hex = dotted
    ? address.slice(0, dotted.index) +
      [0, 2]
        .map((i) =>
          ((Number(dotted[i + 1]) << 8) | Number(dotted[i + 2])).toString(16),
        )
        .join(":")
    : address;
  const [head = "", tail = ""] = hex.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = hex.includes("::")
    ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right]
    : left;
  return groups.map((g) => g.replace(/^0+(?=.)/, ""));
}
