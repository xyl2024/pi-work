"use client";

import { useCallback, useEffect, useRef, useState, type RefObject, type TouchEvent, type WheelEvent } from "react";
import {
  INITIAL_SCROLL_FOLLOW_STATE,
  decideEntryScroll,
  decideScrollFollowOnBottom,
  decideScrollFollowOnGrowth,
  decideScrollFollowOnScroll,
  decideScrollFollowOnTop,
  decideScrollFollowOnTouchMove,
  decideScrollFollowOnViewportResize,
  decideScrollFollowOnWheel,
  elementScrollTop,
  isAtTop,
  resolveScrollFollow,
  resolveScrollFollowPaused,
  type ScrollCommand,
  type ScrollFollowDecision,
  type ScrollMetrics,
} from "@/lib/shared/scroll-follow";

const USER_MESSAGE_TOP_GAP_PX = 16;

const ENTRY_SCROLL_SETTLE_MS = 100;

const VIEWPORT_RESIZE_SETTLE_MS = 150;

export interface UseScrollFollowOptions {
  isActive: boolean;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  lastUserMsgRef: RefObject<HTMLDivElement | null>;
  pausedRef: RefObject<boolean>;
  messageCount: number;
  pendingScrollToUserRef: RefObject<boolean>;
  initialScrollDoneRef: RefObject<boolean>;
  onScrollComplete?: () => void;
}

export interface UseScrollFollowResult {
  showToBottom: boolean;
  atTop: boolean;
  handleScroll: () => void;
  handleWheel: (event: WheelEvent<HTMLDivElement>) => void;
  handleTouchStart: (event: TouchEvent<HTMLDivElement>) => void;
  handleTouchMove: (event: TouchEvent<HTMLDivElement>) => void;
  handleTouchEnd: () => void;
  handlePause: () => void;
  handleResume: () => void;
  handleHeightIncrease: (heightDelta: number) => void;
  handleToBottom: () => void;
  handleToTop: () => void;
  handleExplicitScroll: () => void;
  handleEntryNavigated: () => void;
}

interface ScrollTargets {
  container: HTMLDivElement | null;
  lastUserMessage: HTMLDivElement | null;
  messagesEnd: HTMLDivElement | null;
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

const SCROLL_COMMANDS: Record<ScrollCommand, (targets: ScrollTargets) => void> = {
  none: () => {},
  toBottomSmooth: ({ container }) => {
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
  },
  toBottomInstant: ({ container }) => {
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior: "instant" });
  },
  toTopSmooth: ({ container }) => {
    if (!container) return;
    container.scrollTo({ top: 0, behavior: "smooth" });
  },
  userMessageToTop: ({ container, lastUserMessage }) => {
    if (!container || !lastUserMessage) return;
    const top =
      elementScrollTop({
        containerTop: container.getBoundingClientRect().top,
        elementTop: lastUserMessage.getBoundingClientRect().top,
        containerScrollTop: container.scrollTop,
      }) - USER_MESSAGE_TOP_GAP_PX;
    container.scrollTo({ top, behavior: "smooth" });
  },
  toMessagesEnd: ({ messagesEnd }) => {
    messagesEnd?.scrollIntoView({ behavior: "smooth" });
  },
};

export function useScrollFollow({
  isActive,
  scrollContainerRef,
  messagesEndRef,
  lastUserMsgRef,
  pausedRef,
  messageCount,
  pendingScrollToUserRef,
  initialScrollDoneRef,
  onScrollComplete,
}: UseScrollFollowOptions): UseScrollFollowResult {
  const [showToBottom, setShowToBottom] = useState(INITIAL_SCROLL_FOLLOW_STATE.showToBottom);
  const [atTop, setAtTop] = useState(INITIAL_SCROLL_FOLLOW_STATE.atTop);
  const touchStartYRef = useRef<number | null>(null);
  const viewportResizingRef = useRef(false);

  const readTargets = useCallback(
    (): ScrollTargets => ({
      container: scrollContainerRef.current,
      lastUserMessage: lastUserMsgRef.current,
      messagesEnd: messagesEndRef.current,
    }),
    [scrollContainerRef, lastUserMsgRef, messagesEndRef],
  );

  const syncAtTop = useCallback(() => {
    const metrics = readScrollMetrics(scrollContainerRef.current);
    if (metrics) setAtTop(isAtTop(metrics));
  }, [scrollContainerRef]);

  const apply = useCallback(
    (decision: ScrollFollowDecision) => {
      pausedRef.current = decision.follow.paused ?? pausedRef.current;
      setShowToBottom((prev) => decision.follow.showToBottom ?? prev);
      setAtTop((prev) => decision.follow.atTop ?? prev);
      SCROLL_COMMANDS[decision.command](readTargets());
      syncAtTop();
    },
    [pausedRef, readTargets, syncAtTop],
  );

  const handleScroll = useCallback(() => {
    apply(
      decideScrollFollowOnScroll(readScrollMetrics(scrollContainerRef.current), {
        viewportResizing: viewportResizingRef.current,
      }),
    );
  }, [apply, scrollContainerRef]);

  const handleWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      apply(decideScrollFollowOnWheel(event.deltaY));
    },
    [apply],
  );

  const handleTouchStart = useCallback((event: TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = readTouchY(event);
  }, []);

  const handleTouchMove = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      const touchStartY = touchStartYRef.current;
      const touchCurrentY = readTouchY(event);
      if (touchStartY === null || touchCurrentY === null) return;
      apply(decideScrollFollowOnTouchMove({ touchStartY, touchCurrentY }));
    },
    [apply],
  );

  const handleTouchEnd = useCallback(() => {
    touchStartYRef.current = null;
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const visualViewport = window.visualViewport;
    let baselineHeight = readViewportHeight();
    let timer: number | undefined;
    const settle = () => {
      viewportResizingRef.current = false;
      const heightAfter = readViewportHeight();
      const heightBefore = baselineHeight;
      baselineHeight = heightAfter;
      apply(decideScrollFollowOnViewportResize({ paused: pausedRef.current, heightBefore, heightAfter }));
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
  }, [apply, pausedRef]);

  const handlePause = useCallback(() => {
    apply(resolveScrollFollowPaused());
  }, [apply]);

  const handleResume = useCallback(() => {
    apply(resolveScrollFollow());
  }, [apply]);

  const handleHeightIncrease = useCallback(
    (heightDelta: number) => {
      apply(
        decideScrollFollowOnGrowth(pausedRef.current, {
          heightDelta,
          metrics: readScrollMetrics(scrollContainerRef.current),
          isActive,
        }),
      );
    },
    [apply, isActive, pausedRef, scrollContainerRef],
  );

  const handleToBottom = useCallback(() => {
    apply(decideScrollFollowOnBottom());
  }, [apply]);

  const handleToTop = useCallback(() => {
    apply(decideScrollFollowOnTop());
  }, [apply]);

  const handleExplicitScroll = useCallback(() => {
    apply(resolveScrollFollow());
  }, [apply]);

  useEffect(() => {
    const decision = decideEntryScroll({
      messageCount,
      pendingScrollToUser: pendingScrollToUserRef.current,
      initialScrollDone: initialScrollDoneRef.current,
    });
    pendingScrollToUserRef.current = decision.pendingScrollToUser;
    initialScrollDoneRef.current = decision.initialScrollDone;
    SCROLL_COMMANDS[decision.command](readTargets());
    syncAtTop();
  }, [messageCount, pendingScrollToUserRef, initialScrollDoneRef, readTargets, syncAtTop]);

  const handleEntryNavigated = useCallback(() => {
    window.setTimeout(() => {
      SCROLL_COMMANDS.toMessagesEnd(readTargets());
    }, ENTRY_SCROLL_SETTLE_MS);
    onScrollComplete?.();
  }, [onScrollComplete, readTargets]);

  return {
    showToBottom,
    atTop,
    handleScroll,
    handleWheel,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    handlePause,
    handleResume,
    handleHeightIncrease,
    handleToBottom,
    handleToTop,
    handleExplicitScroll,
    handleEntryNavigated,
  };
}
