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
