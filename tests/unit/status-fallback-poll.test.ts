import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createFallbackPoll,
  FALLBACK_POLL_INTERVAL_MS,
  FALLBACK_POLL_MIN_GAP_MS,
} from "@/lib/server/status-stream/fallback-poll";

afterEach(() => {
  vi.useRealTimers();
});

describe("fallback poll", () => {
  it("fires once per interval while it is running", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const poll = createFallbackPoll({ intervalMs: 100, minGapMs: 0, onChange });

    poll.start();
    vi.advanceTimersByTime(250);

    expect(onChange).toHaveBeenCalledTimes(2);
    poll.stop();
  });

  it("stops firing after stop and starts again on a later start", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const poll = createFallbackPoll({ intervalMs: 100, minGapMs: 0, onChange });

    poll.start();
    vi.advanceTimersByTime(100);
    poll.stop();
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledTimes(1);

    poll.start();
    vi.advanceTimersByTime(100);
    expect(onChange).toHaveBeenCalledTimes(2);
    poll.stop();
  });

  it("runs a single timer however often start is called", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const poll = createFallbackPoll({ intervalMs: 100, minGapMs: 0, onChange });

    poll.start();
    poll.start();
    poll.start();
    vi.advanceTimersByTime(100);

    expect(onChange).toHaveBeenCalledTimes(1);
    poll.stop();
  });

  it("skips a tick that lands within the minimum gap of the last fetch", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const poll = createFallbackPoll({ intervalMs: 100, minGapMs: 250, onChange });

    poll.start();
    poll.noteFetch();
    vi.advanceTimersByTime(200);
    expect(onChange).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(onChange).toHaveBeenCalledTimes(1);
    poll.stop();
  });

  it("counts a fetch reported with an explicit timestamp", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const poll = createFallbackPoll({ intervalMs: 100, minGapMs: 1000, onChange });

    poll.start();
    poll.noteFetch(Date.now() + 500);
    vi.advanceTimersByTime(200);
    expect(onChange).not.toHaveBeenCalled();
    poll.stop();
  });

  it("polls slower than the git cache and leaves a gap shorter than a cycle", () => {
    expect(FALLBACK_POLL_INTERVAL_MS).toBeGreaterThanOrEqual(15_000);
    expect(FALLBACK_POLL_INTERVAL_MS).toBeLessThanOrEqual(30_000);
    expect(FALLBACK_POLL_MIN_GAP_MS).toBeGreaterThan(2_000);
    expect(FALLBACK_POLL_MIN_GAP_MS).toBeLessThan(FALLBACK_POLL_INTERVAL_MS);
  });
});
