export const SCROLL_BOTTOM_THRESHOLD_PX = 24;

export const SCROLL_TOP_THRESHOLD_PX = 4;

export const TOUCH_PAUSE_THRESHOLD_PX = 12;

export const SCROLL_ANIMATION_SETTLE_MS = 250;

export const READER_SCROLL_SETTLE_MS = 160;

const ARRIVAL_TOLERANCE_PX = 1;

export interface ScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

export function scrollFloor(metrics: ScrollMetrics): number {
  return Math.max(0, metrics.scrollHeight - metrics.clientHeight);
}

export function distanceFromBottom(metrics: ScrollMetrics): number {
  return Math.max(0, scrollFloor(metrics) - metrics.scrollTop);
}

export function isAtTop(metrics: ScrollMetrics): boolean {
  return metrics.scrollTop <= SCROLL_TOP_THRESHOLD_PX;
}

export function hasScrollableOverflow(metrics: ScrollMetrics): boolean {
  return metrics.scrollHeight - metrics.clientHeight > SCROLL_TOP_THRESHOLD_PX;
}

export function isNearBottom(metrics: ScrollMetrics, thresholdPx = SCROLL_BOTTOM_THRESHOLD_PX): boolean {
  return Math.abs(scrollFloor(metrics) - metrics.scrollTop) <= thresholdPx;
}

export function isAtExactBottom(metrics: ScrollMetrics): boolean {
  return Math.abs(scrollFloor(metrics) - metrics.scrollTop) <= ARRIVAL_TOLERANCE_PX;
}

export interface TouchDragSample {
  touchStartY: number;
  touchCurrentY: number;
}

export function touchScrollUpDistancePx(drag: TouchDragSample): number {
  return drag.touchCurrentY - drag.touchStartY;
}

export function isUpwardTouchScroll(drag: TouchDragSample, thresholdPx: number = TOUCH_PAUSE_THRESHOLD_PX): boolean {
  return touchScrollUpDistancePx(drag) > thresholdPx;
}

export type ScrollCommand = "none" | "toBottomSmooth" | "toBottomInstant" | "toTopSmooth" | "cancelSmooth";

export interface ScrollFollowSnapshot {
  following: boolean;
  atTop: boolean;
  canScroll: boolean;
  animating: boolean;
  readerPending: boolean;
}

export interface ScrollFollowResult {
  state: ScrollFollowSnapshot;
  command: ScrollCommand;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export class ScrollFollow {
  private following: boolean;
  private target: number | null = null;
  private readerPending = false;
  private atTop = true;
  private canScroll = false;
  private lastTop: number | null = null;
  private instantFloor: number | null = null;

  constructor(initialFollowing = true) {
    this.following = initialFollowing;
  }

  get animating(): boolean {
    return this.target !== null;
  }

  get pending(): boolean {
    return this.readerPending;
  }

  get paused(): boolean {
    return !this.following;
  }

  snapshot(): ScrollFollowSnapshot {
    return {
      following: this.following,
      atTop: this.atTop,
      canScroll: this.canScroll,
      animating: this.animating,
      readerPending: this.readerPending,
    };
  }

  reset(): ScrollFollowResult {
    this.following = true;
    this.target = null;
    this.readerPending = false;
    this.atTop = true;
    this.canScroll = false;
    this.lastTop = null;
    this.instantFloor = null;
    return this.result();
  }

  private result(command: ScrollCommand = "none"): ScrollFollowResult {
    return { state: this.snapshot(), command };
  }

  private updateLayout(metrics: ScrollMetrics): void {
    this.atTop = isAtTop(metrics);
    this.canScroll = hasScrollableOverflow(metrics);
  }

  observeLayout(metrics: ScrollMetrics | null): ScrollFollowResult {
    if (metrics) this.updateLayout(metrics);
    return this.result();
  }

  handleScroll(metrics: ScrollMetrics | null, viewportResizing = false): ScrollFollowResult {
    if (!metrics) return this.result();
    this.updateLayout(metrics);
    if (viewportResizing) return this.result();
    const floor = scrollFloor(metrics);
    const top = metrics.scrollTop;
    if (this.instantFloor !== null) {
      const expected = this.instantFloor;
      this.instantFloor = null;
      if (!this.readerPending && top >= expected - ARRIVAL_TOLERANCE_PX) {
        this.lastTop = top;
        return this.result();
      }
    }
    if (this.target !== null) {
      const target = clamp(this.target, 0, floor);
      if (Math.abs(top - target) <= ARRIVAL_TOLERANCE_PX) {
        this.target = null;
        this.lastTop = top;
        return this.result();
      }
      const previous = this.lastTop ?? top;
      const movingToward =
        this.target >= previous ? top >= previous - ARRIVAL_TOLERANCE_PX : top <= previous + ARRIVAL_TOLERANCE_PX;
      if (!movingToward) {
        this.target = null;
        this.lastTop = top;
        this.following = isNearBottom(metrics);
        return this.result();
      }
      this.lastTop = top;
      return this.result();
    }
    this.lastTop = top;
    if (this.readerPending) {
      if (isAtExactBottom(metrics)) {
        this.readerPending = false;
        this.following = true;
      }
      return this.result();
    }
    this.following = isNearBottom(metrics);
    return this.result();
  }

  handleWheel(deltaY: number, metrics: ScrollMetrics | null = null): ScrollFollowResult {
    const interrupted = this.target !== null;
    this.target = null;
    this.instantFloor = null;
    if (metrics) {
      this.updateLayout(metrics);
      this.lastTop = metrics.scrollTop;
    }
    if (deltaY < 0) {
      this.readerPending = true;
      this.following = false;
    }
    return this.result(interrupted ? "cancelSmooth" : "none");
  }

  handleReaderUp(metrics: ScrollMetrics | null = null): ScrollFollowResult {
    const interrupted = this.target !== null;
    this.target = null;
    this.instantFloor = null;
    this.readerPending = true;
    this.following = false;
    if (metrics) {
      this.updateLayout(metrics);
      this.lastTop = metrics.scrollTop;
    }
    return this.result(interrupted ? "cancelSmooth" : "none");
  }

  handlePause(metrics: ScrollMetrics | null = null): ScrollFollowResult {
    const interrupted = this.target !== null;
    this.target = null;
    this.instantFloor = null;
    this.readerPending = false;
    this.following = false;
    if (metrics) {
      this.updateLayout(metrics);
      this.lastTop = metrics.scrollTop;
    }
    return this.result(interrupted ? "cancelSmooth" : "none");
  }

  handleToBottom(metrics: ScrollMetrics | null): ScrollFollowResult {
    const interrupted = this.target !== null;
    this.target = null;
    this.readerPending = false;
    this.following = true;
    if (!metrics) return this.result(interrupted ? "cancelSmooth" : "none");
    this.updateLayout(metrics);
    const floor = scrollFloor(metrics);
    const top = metrics.scrollTop;
    this.lastTop = top;
    if (isAtExactBottom(metrics)) return this.result(interrupted ? "cancelSmooth" : "none");
    if (interrupted) {
      this.target = floor;
      return this.result("toBottomSmooth");
    }
    if (isNearBottom(metrics)) {
      this.instantFloor = floor;
      return this.result("toBottomInstant");
    }
    this.target = floor;
    return this.result("toBottomSmooth");
  }

  handleToTop(metrics: ScrollMetrics | null): ScrollFollowResult {
    const interrupted = this.target !== null;
    this.target = null;
    this.instantFloor = null;
    this.readerPending = false;
    this.following = false;
    if (!metrics) return this.result(interrupted ? "cancelSmooth" : "none");
    this.updateLayout(metrics);
    this.lastTop = metrics.scrollTop;
    if (isAtTop(metrics)) return this.result(interrupted ? "cancelSmooth" : "none");
    this.target = 0;
    return this.result("toTopSmooth");
  }

  handleHeightIncrease(heightDelta: number, metrics: ScrollMetrics | null, active: boolean): ScrollFollowResult {
    if (!metrics) return this.result();
    this.updateLayout(metrics);
    if (!active || heightDelta <= 0 || !this.following || this.readerPending) return this.result();
    const floor = scrollFloor(metrics);
    if (this.target !== null) {
      if (this.target !== floor) {
        this.target = floor;
        this.lastTop = metrics.scrollTop;
        return this.result("toBottomSmooth");
      }
      return this.result();
    }
    this.lastTop = metrics.scrollTop;
    this.instantFloor = floor;
    return this.result("toBottomInstant");
  }

  handleViewportResize(metrics: ScrollMetrics | null, heightChanged: boolean): ScrollFollowResult {
    if (!metrics) return this.result();
    this.updateLayout(metrics);
    if (!heightChanged || !this.following || this.readerPending) return this.result();
    this.target = null;
    this.lastTop = metrics.scrollTop;
    this.instantFloor = scrollFloor(metrics);
    return this.result("toBottomInstant");
  }

  settleAnimation(metrics: ScrollMetrics | null): ScrollFollowResult {
    const target = this.target;
    this.target = null;
    if (!metrics) return this.result();
    this.updateLayout(metrics);
    if (target !== null) {
      const arrived = Math.abs(metrics.scrollTop - clamp(target, 0, scrollFloor(metrics))) <= ARRIVAL_TOLERANCE_PX;
      if (!arrived) this.following = isNearBottom(metrics);
    }
    this.lastTop = metrics.scrollTop;
    return this.result();
  }

  settleReader(metrics: ScrollMetrics | null): ScrollFollowResult {
    if (!this.readerPending) return this.observeLayout(metrics);
    this.readerPending = false;
    if (!metrics) return this.result();
    this.updateLayout(metrics);
    this.lastTop = metrics.scrollTop;
    this.following = isNearBottom(metrics);
    return this.result();
  }

  handleExplicitScroll(metrics: ScrollMetrics | null): ScrollFollowResult {
    this.target = null;
    this.instantFloor = null;
    this.readerPending = false;
    if (!metrics) return this.result();
    this.updateLayout(metrics);
    this.lastTop = metrics.scrollTop;
    this.following = isNearBottom(metrics);
    return this.result();
  }

  handleEntry(metrics: ScrollMetrics | null, followBottom: boolean): ScrollFollowResult {
    this.target = null;
    this.readerPending = false;
    if (followBottom) this.following = true;
    if (metrics) {
      this.updateLayout(metrics);
      this.lastTop = metrics.scrollTop;
      this.instantFloor = scrollFloor(metrics);
    }
    return this.result("toBottomInstant");
  }
}

export interface EntryScrollSignals {
  messageCount: number;
  pendingScrollToBottom: boolean;
  initialScrollDone: boolean;
}

export interface EntryScrollDecision {
  command: "none" | "toBottomInstant";
  followBottom: boolean;
  pendingScrollToBottom: boolean;
  initialScrollDone: boolean;
}

export function decideEntryScroll(signals: EntryScrollSignals): EntryScrollDecision {
  if (signals.messageCount === 0) {
    return {
      command: "none",
      followBottom: false,
      pendingScrollToBottom: signals.pendingScrollToBottom,
      initialScrollDone: signals.initialScrollDone,
    };
  }
  if (signals.pendingScrollToBottom) {
    return {
      command: "toBottomInstant",
      followBottom: true,
      pendingScrollToBottom: false,
      initialScrollDone: true,
    };
  }
  if (!signals.initialScrollDone) {
    return {
      command: "toBottomInstant",
      followBottom: false,
      pendingScrollToBottom: false,
      initialScrollDone: true,
    };
  }
  return {
    command: "none",
    followBottom: false,
    pendingScrollToBottom: signals.pendingScrollToBottom,
    initialScrollDone: signals.initialScrollDone,
  };
}
