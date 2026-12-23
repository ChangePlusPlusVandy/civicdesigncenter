import type { Decision, GameEvent, RuleError, RuleErrorCode } from "./types.ts";

export function ok(...events: GameEvent[]): Decision {
  return { ok: true, events };
}

export function fail(
  code: RuleErrorCode,
  message: string,
): { ok: false; error: RuleError } {
  return { ok: false, error: { code, message } };
}

// A lookup that ignores inherited keys such as "constructor".
export function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
