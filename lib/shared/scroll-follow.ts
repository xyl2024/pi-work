export const SCROLL_BOTTOM_THRESHOLD_PX = 100;

export const SCROLL_TOP_THRESHOLD_PX = 4;

export const TOUCH_PAUSE_THRESHOLD_PX = 12;

export interface ScrollFollowState {
  paused: boolean;
  showToBottom: boolean;
  atTop: boolean;
}

export const INITIAL_SCROLL_FOLLOW_STATE: ScrollFollowState = {
  paused: false,
  showToBottom: false,
  atTop: true,
};

export interface ScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

export function distanceFromBottom(metrics: ScrollMetrics): number {
  return metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
}

export function isAtTop(metrics: ScrollMetrics): boolean {
  return metrics.scrollTop <= SCROLL_TOP_THRESHOLD_PX;
}

export function hasScrollableOverflow(metrics: ScrollMetrics): boolean {
  return metrics.scrollHeight - metrics.clientHeight > SCROLL_TOP_THRESHOLD_PX;
}

export type ScrollCommand = "none" | "toBottomSmooth" | "toBottomInstant" | "toTopSmooth" | "toMessagesEnd";

export interface ScrollFollowDecision {
  follow: Partial<ScrollFollowState>;
  command: ScrollCommand;
}

export const NO_FOLLOW_CHANGE: ScrollFollowDecision = { follow: {}, command: "none" };

const PAUSED_SCROLL_FOLLOW: ScrollFollowDecision = {
  follow: { paused: true, showToBottom: true },
  command: "none",
};

export function decideScrollFollowOnWheel(deltaY: number): ScrollFollowDecision {
  return deltaY < 0 ? PAUSED_SCROLL_FOLLOW : NO_FOLLOW_CHANGE;
}

export interface TouchDragSample {
  touchStartY: number;
  touchCurrentY: number;
}

export function upwardTouchDistancePx(drag: TouchDragSample): number {
  return drag.touchStartY - drag.touchCurrentY;
}

export function isUpwardTouchScroll(drag: TouchDragSample, thresholdPx: number = TOUCH_PAUSE_THRESHOLD_PX): boolean {
  return upwardTouchDistancePx(drag) > thresholdPx;
}

export function decideScrollFollowOnTouchMove(
  drag: TouchDragSample,
  thresholdPx: number = TOUCH_PAUSE_THRESHOLD_PX,
): ScrollFollowDecision {
  return isUpwardTouchScroll(drag, thresholdPx) ? PAUSED_SCROLL_FOLLOW : NO_FOLLOW_CHANGE;
}

export function resolveScrollFollowPaused(): ScrollFollowDecision {
  return PAUSED_SCROLL_FOLLOW;
}

export interface ScrollFollowScrollContext {
  viewportResizing?: boolean;
}

export function decideScrollFollowOnScroll(
  metrics: ScrollMetrics | null,
  context?: ScrollFollowScrollContext,
): ScrollFollowDecision {
  if (!metrics) return NO_FOLLOW_CHANGE;
  if (context?.viewportResizing) return { follow: { atTop: isAtTop(metrics) }, command: "none" };
  const nearBottom = distanceFromBottom(metrics) < SCROLL_BOTTOM_THRESHOLD_PX;
  return {
    follow: { paused: !nearBottom, showToBottom: !nearBottom, atTop: isAtTop(metrics) },
    command: "none",
  };
}

export interface ViewportResizeSignal {
  paused: boolean;
  heightBefore: number;
  heightAfter: number;
}

export function decideScrollFollowOnViewportResize(signal: ViewportResizeSignal): ScrollFollowDecision {
  if (signal.paused || signal.heightAfter === signal.heightBefore) return NO_FOLLOW_CHANGE;
  return { follow: { paused: false, showToBottom: false }, command: "toBottomInstant" };
}

export interface ScrollGrowth {
  heightDelta: number;
  metrics: ScrollMetrics | null;
  isActive: boolean;
}

export function decideScrollFollowOnGrowth(paused: boolean, growth: ScrollGrowth): ScrollFollowDecision {
  if (!growth.isActive || !growth.metrics || paused || growth.heightDelta <= 0) {
    return NO_FOLLOW_CHANGE;
  }
  const distanceBeforeGrowth = distanceFromBottom(growth.metrics) - growth.heightDelta;
  if (distanceBeforeGrowth > SCROLL_BOTTOM_THRESHOLD_PX) return NO_FOLLOW_CHANGE;
  return { follow: { paused: false, showToBottom: false }, command: "toBottomInstant" };
}

export function decideScrollFollowOnBottom(): ScrollFollowDecision {
  return { follow: { paused: false, showToBottom: false }, command: "toBottomSmooth" };
}

export function decideScrollFollowOnTop(): ScrollFollowDecision {
  return { follow: {}, command: "toTopSmooth" };
}

export function resolveScrollFollow(): ScrollFollowDecision {
  return { follow: { paused: false, showToBottom: false }, command: "none" };
}

const RESUMED_SCROLL_FOLLOW: Partial<ScrollFollowState> = { paused: false, showToBottom: false };

export interface EntryScrollSignals {
  messageCount: number;
  pendingScrollToBottom: boolean;
  initialScrollDone: boolean;
}

export interface EntryScrollDecision {
  command: ScrollCommand;
  follow: Partial<ScrollFollowState>;
  pendingScrollToBottom: boolean;
  initialScrollDone: boolean;
}

export function decideEntryScroll(signals: EntryScrollSignals): EntryScrollDecision {
  if (signals.messageCount === 0) {
    return {
      command: "none",
      follow: {},
      pendingScrollToBottom: signals.pendingScrollToBottom,
      initialScrollDone: signals.initialScrollDone,
    };
  }
  if (signals.pendingScrollToBottom) {
    return {
      command: "toBottomInstant",
      follow: RESUMED_SCROLL_FOLLOW,
      pendingScrollToBottom: false,
      initialScrollDone: true,
    };
  }
  if (!signals.initialScrollDone) {
    return { command: "toBottomInstant", follow: {}, pendingScrollToBottom: false, initialScrollDone: true };
  }
  return {
    command: "none",
    follow: {},
    pendingScrollToBottom: signals.pendingScrollToBottom,
    initialScrollDone: signals.initialScrollDone,
  };
}
