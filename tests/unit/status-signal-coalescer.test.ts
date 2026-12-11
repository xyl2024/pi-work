import { afterEach, describe, expect, it, vi } from "vitest";

import { createSignalCoalescer } from "@/lib/server/status-stream/coalesce";

afterEach(() => {
  vi.useRealTimers();
});

describe("status signal coalescer", () => {
  it("delivers a burst of signals as one refresh after the window", () => {
    vi.useFakeTimers();
    const onSignal = vi.fn();
    const coalescer = createSignalCoalescer(onSignal, 75);

    coalescer.signal();
    coalescer.signal();
    coalescer.signal();
    expect(onSignal).not.toHaveBeenCalled();

    vi.advanceTimersByTime(75);
    expect(onSignal).toHaveBeenCalledTimes(1);

    coalescer.signal();
    vi.advanceTimersByTime(75);
    expect(onSignal).toHaveBeenCalledTimes(2);
  });

  it("folds a signal that arrives while a window is already open", () => {
    vi.useFakeTimers();
    const onSignal = vi.fn();
    const coalescer = createSignalCoalescer(onSignal, 50);

    coalescer.signal();
    vi.advanceTimersByTime(40);
    coalescer.signal();
    vi.advanceTimersByTime(10);
    expect(onSignal).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(40);
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it("drops a pending signal when disposed", () => {
    vi.useFakeTimers();
    const onSignal = vi.fn();
    const coalescer = createSignalCoalescer(onSignal, 75);

    coalescer.signal();
    coalescer.dispose();
    vi.advanceTimersByTime(200);

    expect(onSignal).not.toHaveBeenCalled();
  });
});
