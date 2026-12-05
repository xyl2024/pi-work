import { afterEach, describe, expect, it, vi } from "vitest";

import { createPermissionCardTimer } from "@/lib/client/permission-card-timer";

afterEach(() => {
  vi.useRealTimers();
});

describe("permission card timer", () => {
  it("collapses the card once without sending anything of its own", () => {
    vi.useFakeTimers();
    const onExpire = vi.fn();
    const timer = createPermissionCardTimer(onExpire, 1_000);

    timer.start();
    vi.advanceTimersByTime(999);
    expect(onExpire).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onExpire).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5_000);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("restarts from the newer request instead of stacking timers", () => {
    vi.useFakeTimers();
    const onExpire = vi.fn();
    const timer = createPermissionCardTimer(onExpire, 1_000);

    timer.start();
    vi.advanceTimersByTime(600);
    timer.start();
    vi.advanceTimersByTime(600);
    expect(onExpire).not.toHaveBeenCalled();

    vi.advanceTimersByTime(400);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("forgets the deadline when the card is answered in time", () => {
    vi.useFakeTimers();
    const onExpire = vi.fn();
    const timer = createPermissionCardTimer(onExpire, 1_000);

    timer.start();
    timer.clear();
    vi.advanceTimersByTime(5_000);

    expect(onExpire).not.toHaveBeenCalled();
  });
});
