import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRetry, retryDelay } from "./retry";

describe("retryDelay", () => {
  it("doubles from 1 s and stops at 10 s", () => {
    expect([0, 1, 2, 3, 4, 9].map(retryDelay)).toEqual([
      1000, 2000, 4000, 8000, 10_000, 10_000,
    ]);
  });
});

describe("createRetry (REQ-105)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("connects again after each refusal, slower each time", () => {
    const connect = vi.fn();
    const retry = createRetry(connect);
    retry.refused();
    vi.advanceTimersByTime(999);
    expect(connect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(connect).toHaveBeenCalledTimes(1);
    retry.refused();
    vi.advanceTimersByTime(1999);
    expect(connect).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("starts from 1 s again after a connect", () => {
    const connect = vi.fn();
    const retry = createRetry(connect);
    retry.refused();
    vi.advanceTimersByTime(1000);
    retry.refused();
    retry.connected();
    vi.advanceTimersByTime(5000);
    expect(connect).toHaveBeenCalledTimes(1); // the pending retry was dropped
    retry.refused();
    vi.advanceTimersByTime(1000);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("never connects after stop", () => {
    const connect = vi.fn();
    const retry = createRetry(connect);
    retry.refused();
    retry.stop();
    vi.advanceTimersByTime(60_000);
    expect(connect).not.toHaveBeenCalled();
  });
});
