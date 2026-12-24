// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import type { WheelEvent as ReactWheelEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useScrollFollow, type UseScrollFollowResult } from "@/components/chat/chat-window/hooks/useScrollFollow";
import { READER_SCROLL_SETTLE_MS } from "@/lib/shared/scroll-follow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let scrollHeight = 5000;
let clientHeight = 600;
let scrollTop = 4400;
let calls: ScrollToOptions[] = [];
let scrollContainer: HTMLDivElement;
let host: HTMLDivElement;
let root: Root;
let follow: UseScrollFollowResult;

const scrollContainerRef = { current: null as HTMLDivElement | null };
const pausedRef = { current: false };
const pendingScrollToBottomRef = { current: false };
const initialScrollDoneRef = { current: true };
let ready = true;
let sessionKey: string | null = "s1";
let messageCount = 4;

function floor(): number {
  return Math.max(0, scrollHeight - clientHeight);
}

function setScrollTop(top: number): void {
  scrollTop = Math.max(0, Math.min(floor(), top));
}

function setMetrics(height: number, top: number): void {
  scrollHeight = height;
  setScrollTop(top);
}

function Harness() {
  const result = useScrollFollow({
    isActive: true,
    ready,
    sessionKey,
    scrollContainerRef,
    pausedRef,
    messageCount,
    pendingScrollToBottomRef,
    initialScrollDoneRef,
  });
  useEffect(() => {
    follow = result;
  });
  return null;
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(async () => {
  scrollHeight = 5000;
  clientHeight = 600;
  scrollTop = 4400;
  calls = [];
  pausedRef.current = false;
  pendingScrollToBottomRef.current = false;
  initialScrollDoneRef.current = true;
  ready = true;
  sessionKey = "s1";
  messageCount = 4;
  scrollContainer = document.createElement("div");
  Object.defineProperty(scrollContainer, "scrollHeight", { configurable: true, get: () => scrollHeight });
  Object.defineProperty(scrollContainer, "clientHeight", { configurable: true, get: () => clientHeight });
  Object.defineProperty(scrollContainer, "scrollTop", {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = value;
    },
  });
  scrollContainer.scrollTo = ((options?: ScrollToOptions | number, y?: number) => {
    const settings = typeof options === "number" ? { top: y ?? 0 } : (options ?? {});
    calls.push(settings);
    if (settings.behavior !== "smooth") setScrollTop(settings.top ?? scrollTop);
  }) as typeof scrollContainer.scrollTo;
  scrollContainerRef.current = scrollContainer;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Harness)));
  await flush();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  scrollContainerRef.current = null;
});

describe("useScrollFollow", () => {
  it("pauses immediately on an upward wheel, blocks growth, and resumes after settling near the bottom", async () => {
    expect(follow.showToBottom).toBe(false);
    expect(pausedRef.current).toBe(false);

    await act(async () => {
      follow.handleWheel({ deltaY: -1 } as ReactWheelEvent<HTMLDivElement>);
    });
    expect(follow.showToBottom).toBe(true);
    expect(pausedRef.current).toBe(true);

    await act(async () => {
      follow.handleHeightIncrease(120);
    });
    expect(calls).toEqual([]);

    await act(async () => {
      setMetrics(5000, 3800);
      follow.handleScroll();
    });
    expect(follow.showToBottom).toBe(true);

    await act(async () => {
      setMetrics(5000, 4380);
      follow.handleScroll();
      await new Promise((resolve) => setTimeout(resolve, READER_SCROLL_SETTLE_MS + 40));
    });
    expect(follow.showToBottom).toBe(false);
    expect(pausedRef.current).toBe(false);
  });

  it("keeps following through a smooth bottom landing and retargets growth", async () => {
    await act(async () => {
      setMetrics(5000, 4000);
      follow.handlePause();
    });
    expect(follow.showToBottom).toBe(true);
    calls = [];

    await act(async () => {
      follow.handleToBottom();
    });
    expect(calls).toEqual([{ top: 5000, behavior: "smooth" }]);
    expect(follow.showToBottom).toBe(false);

    await act(async () => {
      setScrollTop(4100);
      follow.handleScroll();
    });
    expect(follow.showToBottom).toBe(false);
    expect(pausedRef.current).toBe(false);

    await act(async () => {
      setMetrics(5120, 4100);
      follow.handleHeightIncrease(120);
    });
    expect(calls).toEqual([
      { top: 5000, behavior: "smooth" },
      { top: 5120, behavior: "smooth" },
    ]);

    await act(async () => {
      setScrollTop(4520);
      follow.handleScroll();
    });
    expect(follow.showToBottom).toBe(false);

    await act(async () => {
      setMetrics(5160, 4520);
      follow.handleHeightIncrease(40);
    });
    expect(calls[calls.length - 1]).toEqual({ top: 5160, behavior: "instant" });
    expect(scrollTop).toBe(4560);
    expect(follow.showToBottom).toBe(false);
  });
  it("lands a newly selected session at the bottom even after the first one was scrolled", async () => {
    await act(async () => {
      setMetrics(5000, 4000);
      follow.handlePause();
    });
    expect(follow.showToBottom).toBe(true);
    calls = [];
    initialScrollDoneRef.current = true;
    sessionKey = "s2";

    await act(async () => {
      root.render(createElement(Harness));
    });
    await flush();

    expect(calls).toEqual([{ top: 5000, behavior: "instant" }]);
    expect(initialScrollDoneRef.current).toBe(true);
    expect(follow.showToBottom).toBe(false);
    expect(pausedRef.current).toBe(false);
  });

  it("defers the first-entry landing until the transcript is ready and laid out", async () => {
    initialScrollDoneRef.current = false;
    ready = false;
    calls = [];

    await act(async () => {
      root.render(createElement(Harness));
    });
    await flush();
    expect(calls).toEqual([]);
    expect(initialScrollDoneRef.current).toBe(false);

    clientHeight = 0;
    ready = true;
    await act(async () => {
      root.render(createElement(Harness));
    });
    await flush();
    expect(calls).toEqual([]);
    expect(initialScrollDoneRef.current).toBe(false);

    clientHeight = 600;
    messageCount = 5;
    await act(async () => {
      root.render(createElement(Harness));
    });
    await flush();
    expect(calls).toEqual([{ top: 5000, behavior: "instant" }]);
    expect(initialScrollDoneRef.current).toBe(true);
  });
});
