"use client";

import { useCallback, useEffect, useRef, useState, type RefObject, type TouchEvent, type WheelEvent } from "react";
import {
  READER_SCROLL_SETTLE_MS,
  SCROLL_ANIMATION_SETTLE_MS,
  ScrollFollow,
  decideEntryScroll,
  isUpwardTouchScroll,
  type ScrollCommand,
  type ScrollFollowResult,
  type ScrollMetrics,
} from "@/lib/shared/scroll-follow";

const ENTRY_SCROLL_SETTLE_MS = 100;

const VIEWPORT_RESIZE_SETTLE_MS = 150;

export interface UseScrollFollowOptions {
  isActive: boolean;
  ready: boolean;
  sessionKey: string | null;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  pausedRef: RefObject<boolean>;
  messageCount: number;
  pendingScrollToBottomRef: RefObject<boolean>;
  initialScrollDoneRef: RefObject<boolean>;
  onScrollComplete?: () => void;
}

export interface UseScrollFollowResult {
  showToBottom: boolean;
  atTop: boolean;
  canScroll: boolean;
  handleScroll: () => void;
  handleWheel: (event: WheelEvent<HTMLDivElement>) => void;
  handleTouchStart: (event: TouchEvent<HTMLDivElement>) => void;
  handleTouchMove: (event: TouchEvent<HTMLDivElement>) => void;
  handleTouchEnd: () => void;
  handlePause: () => void;
  handleHeightIncrease: (heightDelta: number) => void;
  handleToBottom: () => void;
  handleToTop: () => void;
  handleExplicitScroll: () => void;
  handleEntryNavigated: () => void;
}

function readScrollMetrics(el: HTMLDivElement | null): ScrollMetrics | null {
  if (!el) return null;
  return { scrollHeight: el.scrollHeight, scrollTop: el.scrollTop, clientHeight: el.clientHeight };
}

function readViewportHeight(): number {
  if (typeof window === "undefined") return 0;
  return window.visualViewport?.height ?? window.innerHeight;
}

function readTouchY(event: TouchEvent<HTMLDivElement>): number | null {
  return event.touches[0]?.clientY ?? null;
}

const SCROLL_COMMANDS: Record<ScrollCommand, (container: HTMLDivElement | null) => void> = {
  none: () => {},
  cancelSmooth: (container) => {
    if (!container) return;
    container.scrollTo({ top: container.scrollTop, behavior: "instant" });
  },
  toBottomSmooth: (container) => {
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
  },
  toBottomInstant: (container) => {
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior: "instant" });
  },
  toTopSmooth: (container) => {
    if (!container) return;
    container.scrollTo({ top: 0, behavior: "smooth" });
  },
};

interface ScrollFollowView {
  following: boolean;
  atTop: boolean;
  canScroll: boolean;
}

export function useScrollFollow({
  isActive,
  ready,
  sessionKey,
  scrollContainerRef,
  pausedRef,
  messageCount,
  pendingScrollToBottomRef,
  initialScrollDoneRef,
  onScrollComplete,
}: UseScrollFollowOptions): UseScrollFollowResult {
  const controllerRef = useRef<ScrollFollow | null>(null);
  if (controllerRef.current === null) controllerRef.current = new ScrollFollow(true);
  const controller = controllerRef.current;
  const [view, setView] = useState<ScrollFollowView>(() => {
    const snapshot = controller.snapshot();
    return { following: snapshot.following, atTop: snapshot.atTop, canScroll: snapshot.canScroll };
  });
  const animationTimerRef = useRef<number | null>(null);
  const readerTimerRef = useRef<number | null>(null);
  const entryTimerRef = useRef<number | null>(null);
  const entrySessionRef = useRef<string | null | undefined>(undefined);
  const entrySessionInitializedRef = useRef(false);
  const applyRef = useRef<(result: ScrollFollowResult) => void>(() => {});
  const runEntryRef = useRef<() => void>(() => {});
  const touchStartYRef = useRef<number | null>(null);
  const touchActiveRef = useRef(false);
  const viewportResizingRef = useRef(false);

  const readMetrics = useCallback(() => readScrollMetrics(scrollContainerRef.current), [scrollContainerRef]);

  const clearAnimationTimer = useCallback(() => {
    if (animationTimerRef.current !== null) window.clearTimeout(animationTimerRef.current);
    animationTimerRef.current = null;
  }, []);

  const clearReaderTimer = useCallback(() => {
    if (readerTimerRef.current !== null) window.clearTimeout(readerTimerRef.current);
    readerTimerRef.current = null;
  }, []);

  const scheduleAnimationSettle = useCallback(() => {
    clearAnimationTimer();
    if (!controller.animating) return;
    animationTimerRef.current = window.setTimeout(() => {
      animationTimerRef.current = null;
      applyRef.current(controller.settleAnimation(readMetrics()));
    }, SCROLL_ANIMATION_SETTLE_MS);
  }, [clearAnimationTimer, controller, readMetrics]);

  const scheduleReaderSettle = useCallback(() => {
    clearReaderTimer();
    if (!controller.pending) return;
    const settle = () => {
      readerTimerRef.current = null;
      if (touchActiveRef.current) {
        readerTimerRef.current = window.setTimeout(settle, READER_SCROLL_SETTLE_MS);
        return;
      }
      applyRef.current(controller.settleReader(readMetrics()));
    };
    readerTimerRef.current = window.setTimeout(settle, READER_SCROLL_SETTLE_MS);
  }, [clearReaderTimer, controller, readMetrics]);

  const apply = useCallback(
    (result: ScrollFollowResult) => {
      SCROLL_COMMANDS[result.command](scrollContainerRef.current);
      const snapshot = controller.observeLayout(readMetrics()).state;
      pausedRef.current = !snapshot.following;
      setView((previous) => {
        if (
          previous.following === snapshot.following &&
          previous.atTop === snapshot.atTop &&
          previous.canScroll === snapshot.canScroll
        ) {
          return previous;
        }
        return { following: snapshot.following, atTop: snapshot.atTop, canScroll: snapshot.canScroll };
      });
      if (controller.animating) scheduleAnimationSettle();
      else clearAnimationTimer();
      if (controller.pending) scheduleReaderSettle();
      else clearReaderTimer();
    },
    [
      clearAnimationTimer,
      clearReaderTimer,
      controller,
      pausedRef,
      readMetrics,
      scheduleAnimationSettle,
      scheduleReaderSettle,
      scrollContainerRef,
    ],
  );
  applyRef.current = apply;

  useEffect(
    () => () => {
      clearAnimationTimer();
      clearReaderTimer();
      if (entryTimerRef.current !== null) window.clearTimeout(entryTimerRef.current);
      entryTimerRef.current = null;
    },
    [clearAnimationTimer, clearReaderTimer],
  );

  const runEntry = useCallback(() => {
    if (entrySessionRef.current !== sessionKey) {
      const sessionChanged = entrySessionInitializedRef.current;
      entrySessionInitializedRef.current = true;
      entrySessionRef.current = sessionKey;
      if (sessionChanged) {
        controller.reset();
        initialScrollDoneRef.current = false;
        if (entryTimerRef.current !== null) window.clearTimeout(entryTimerRef.current);
        entryTimerRef.current = null;
        clearAnimationTimer();
        clearReaderTimer();
        touchStartYRef.current = null;
        touchActiveRef.current = false;
      }
    }
    const metrics = readMetrics();
    const decision = decideEntryScroll({
      messageCount,
      pendingScrollToBottom: pendingScrollToBottomRef.current,
      initialScrollDone: initialScrollDoneRef.current,
    });
    if (!metrics || metrics.clientHeight === 0) {
      apply(controller.observeLayout(metrics));
      return;
    }
    pendingScrollToBottomRef.current = decision.pendingScrollToBottom;
    initialScrollDoneRef.current = decision.initialScrollDone;
    if (decision.command === "toBottomInstant") {
      apply(controller.handleEntry(metrics, decision.followBottom));
      return;
    }
    apply(controller.observeLayout(metrics));
  }, [
    apply,
    clearAnimationTimer,
    clearReaderTimer,
    controller,
    initialScrollDoneRef,
    messageCount,
    pendingScrollToBottomRef,
    readMetrics,
    sessionKey,
  ]);
  runEntryRef.current = runEntry;

  useEffect(() => {
    if (!ready) {
      apply(controller.observeLayout(readMetrics()));
      return;
    }
    runEntry();
  }, [apply, controller, isActive, readMetrics, ready, runEntry]);

  useEffect(() => {
    if (!ready) return;
    const container = scrollContainerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (initialScrollDoneRef.current && !pendingScrollToBottomRef.current) return;
      const metrics = readMetrics();
      if (!metrics || metrics.clientHeight === 0) return;
      runEntryRef.current();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [initialScrollDoneRef, pendingScrollToBottomRef, readMetrics, ready, scrollContainerRef, sessionKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const visualViewport = window.visualViewport;
    let baselineHeight = readViewportHeight();
    let timer: number | undefined;
    const settle = () => {
      viewportResizingRef.current = false;
      const heightAfter = readViewportHeight();
      const heightChanged = heightAfter !== baselineHeight;
      baselineHeight = heightAfter;
      apply(controller.handleViewportResize(readMetrics(), heightChanged));
    };
    const onViewportChange = () => {
      viewportResizingRef.current = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, VIEWPORT_RESIZE_SETTLE_MS);
    };
    const target: VisualViewport | Window = visualViewport ?? window;
    target.addEventListener("resize", onViewportChange);
    visualViewport?.addEventListener("scroll", onViewportChange);
    return () => {
      window.clearTimeout(timer);
      viewportResizingRef.current = false;
      target.removeEventListener("resize", onViewportChange);
      visualViewport?.removeEventListener("scroll", onViewportChange);
    };
  }, [apply, controller, readMetrics]);

  const handleScroll = useCallback(() => {
    const metrics = readMetrics();
    apply(viewportResizingRef.current ? controller.observeLayout(metrics) : controller.handleScroll(metrics));
  }, [apply, controller, readMetrics]);

  const handleWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      apply(controller.handleWheel(event.deltaY, readMetrics()));
    },
    [apply, controller, readMetrics],
  );

  const handleTouchStart = useCallback((event: TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = readTouchY(event);
    touchActiveRef.current = true;
  }, []);

  const handleTouchMove = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      const touchStartY = touchStartYRef.current;
      const touchCurrentY = readTouchY(event);
      if (touchStartY === null || touchCurrentY === null) return;
      if (!isUpwardTouchScroll({ touchStartY, touchCurrentY })) return;
      if (controller.pending || controller.paused) return;
      apply(controller.handleReaderUp(readMetrics()));
    },
    [apply, controller, readMetrics],
  );

  const handleTouchEnd = useCallback(() => {
    touchStartYRef.current = null;
    touchActiveRef.current = false;
    if (controller.pending) scheduleReaderSettle();
  }, [controller, scheduleReaderSettle]);

  const handlePause = useCallback(() => {
    apply(controller.handlePause(readMetrics()));
  }, [apply, controller, readMetrics]);

  const handleHeightIncrease = useCallback(
    (heightDelta: number) => {
      apply(controller.handleHeightIncrease(heightDelta, readMetrics(), isActive));
    },
    [apply, controller, isActive, readMetrics],
  );

  const handleToBottom = useCallback(() => {
    apply(controller.handleToBottom(readMetrics()));
  }, [apply, controller, readMetrics]);

  const handleToTop = useCallback(() => {
    apply(controller.handleToTop(readMetrics()));
  }, [apply, controller, readMetrics]);

  const handleExplicitScroll = useCallback(() => {
    apply(controller.handleExplicitScroll(readMetrics()));
  }, [apply, controller, readMetrics]);

  const handleEntryNavigated = useCallback(() => {
    if (entryTimerRef.current !== null) window.clearTimeout(entryTimerRef.current);
    entryTimerRef.current = window.setTimeout(() => {
      entryTimerRef.current = null;
      apply(controller.handleToBottom(readMetrics()));
    }, ENTRY_SCROLL_SETTLE_MS);
    onScrollComplete?.();
  }, [apply, controller, onScrollComplete, readMetrics]);

  return {
    showToBottom: !view.following,
    atTop: view.atTop,
    canScroll: view.canScroll,
    handleScroll,
    handleWheel,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    handlePause,
    handleHeightIncrease,
    handleToBottom,
    handleToTop,
    handleExplicitScroll,
    handleEntryNavigated,
  };
}
