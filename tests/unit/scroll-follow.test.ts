import { describe, expect, it } from "vitest";
import {
  INITIAL_SCROLL_FOLLOW_STATE,
  NO_FOLLOW_CHANGE,
  SCROLL_BOTTOM_THRESHOLD_PX,
  SCROLL_TOP_THRESHOLD_PX,
  TOUCH_PAUSE_THRESHOLD_PX,
  decideEntryScroll,
  decideScrollFollowOnBottom,
  decideScrollFollowOnGrowth,
  decideScrollFollowOnScroll,
  decideScrollFollowOnTop,
  decideScrollFollowOnTouchMove,
  decideScrollFollowOnViewportResize,
  decideScrollFollowOnWheel,
  distanceFromBottom,
  hasScrollableOverflow,
  isAtTop,
  isUpwardTouchScroll,
  resolveScrollFollow,
  upwardTouchDistancePx,
  type ScrollMetrics,
} from "@/lib/shared/scroll-follow";

function metrics(scrollTop: number, scrollHeight = 5000, clientHeight = 600): ScrollMetrics {
  return { scrollHeight, scrollTop, clientHeight };
}

function metricsWithDistanceFromBottom(distance: number): ScrollMetrics {
  return metrics(5000 - 600 - distance);
}

describe("distanceFromBottom", () => {
  it("is the layout left below the viewport", () => {
    expect(distanceFromBottom(metrics(4000))).toBe(400);
  });

  it("is zero at the very bottom and positive above it", () => {
    expect(distanceFromBottom(metrics(4400))).toBe(0);
    expect(distanceFromBottom(metrics(4390))).toBe(10);
  });
});

describe("hasScrollableOverflow", () => {
  it("is false while the transcript fits the viewport", () => {
    expect(hasScrollableOverflow(metrics(0, 500, 600))).toBe(false);
    expect(hasScrollableOverflow(metrics(0, 600, 600))).toBe(false);
  });

  it("is true once the transcript runs past the viewport", () => {
    expect(hasScrollableOverflow(metrics(0, 600 + SCROLL_TOP_THRESHOLD_PX, 600))).toBe(false);
    expect(hasScrollableOverflow(metrics(0, 601 + SCROLL_TOP_THRESHOLD_PX, 600))).toBe(true);
  });
});

describe("isAtTop", () => {
  it("is true at the top edge, with rounding slop", () => {
    expect(isAtTop(metrics(0))).toBe(true);
    expect(isAtTop(metrics(SCROLL_TOP_THRESHOLD_PX))).toBe(true);
    expect(isAtTop(metrics(SCROLL_TOP_THRESHOLD_PX + 1))).toBe(false);
    expect(isAtTop(metrics(1200))).toBe(false);
  });
});

describe("decideScrollFollowOnWheel", () => {
  it("starts following with no affordance, showing the top", () => {
    expect(INITIAL_SCROLL_FOLLOW_STATE).toEqual({
      paused: false,
      showToBottom: false,
      atTop: true,
    });
  });

  it("pauses and shows the button on an upward wheel", () => {
    expect(decideScrollFollowOnWheel(-1)).toEqual({
      follow: { paused: true, showToBottom: true },
      command: "none",
    });
  });

  it("changes nothing on a downward wheel", () => {
    expect(decideScrollFollowOnWheel(120)).toEqual(NO_FOLLOW_CHANGE);
    expect(decideScrollFollowOnWheel(0)).toEqual(NO_FOLLOW_CHANGE);
  });
});

describe("upwardTouchDistancePx", () => {
  it("is positive when the finger travels up the screen", () => {
    expect(upwardTouchDistancePx({ touchStartY: 400, touchCurrentY: 380 })).toBe(20);
  });

  it("is negative when the finger travels down", () => {
    expect(upwardTouchDistancePx({ touchStartY: 380, touchCurrentY: 400 })).toBe(-20);
  });

  it("is zero when the finger has not moved", () => {
    expect(upwardTouchDistancePx({ touchStartY: 400, touchCurrentY: 400 })).toBe(0);
  });
});

describe("isUpwardTouchScroll", () => {
  it("needs both an upward direction and the threshold travelled", () => {
    expect(isUpwardTouchScroll({ touchStartY: 400, touchCurrentY: 400 - TOUCH_PAUSE_THRESHOLD_PX - 1 })).toBe(true);
  });

  it("holds back exactly at the threshold", () => {
    expect(isUpwardTouchScroll({ touchStartY: 400, touchCurrentY: 400 - TOUCH_PAUSE_THRESHOLD_PX })).toBe(false);
  });

  it("never counts a downward drag, however far it travels", () => {
    expect(isUpwardTouchScroll({ touchStartY: 100, touchCurrentY: 640 })).toBe(false);
  });
});

describe("decideScrollFollowOnTouchMove", () => {
  it("keeps following through a short finger jitter", () => {
    expect(
      decideScrollFollowOnTouchMove({
        touchStartY: 400,
        touchCurrentY: 400 - TOUCH_PAUSE_THRESHOLD_PX,
      }),
    ).toEqual(NO_FOLLOW_CHANGE);
  });

  it("pauses once the upward travel passes the threshold", () => {
    expect(
      decideScrollFollowOnTouchMove({
        touchStartY: 400,
        touchCurrentY: 400 - TOUCH_PAUSE_THRESHOLD_PX - 1,
      }),
    ).toEqual({ follow: { paused: true, showToBottom: true }, command: "none" });
  });

  it("measures against the start of the gesture, so a long drag is cumulative", () => {
    expect(decideScrollFollowOnTouchMove({ touchStartY: 800, touchCurrentY: 700 })).toEqual({
      follow: { paused: true, showToBottom: true },
      command: "none",
    });
  });

  it("leaves a downward drag alone: it scrolls towards the bottom", () => {
    expect(decideScrollFollowOnTouchMove({ touchStartY: 200, touchCurrentY: 900 })).toEqual(NO_FOLLOW_CHANGE);
  });
});

describe("decideScrollFollowOnScroll", () => {
  it("follows while inside the bottom threshold", () => {
    expect(decideScrollFollowOnScroll(metricsWithDistanceFromBottom(SCROLL_BOTTOM_THRESHOLD_PX - 1))).toEqual({
      follow: { paused: false, showToBottom: false, atTop: false },
      command: "none",
    });
  });

  it("follows exactly at the bottom", () => {
    expect(decideScrollFollowOnScroll(metricsWithDistanceFromBottom(0))).toEqual({
      follow: { paused: false, showToBottom: false, atTop: false },
      command: "none",
    });
  });

  it("pauses at the threshold and above it", () => {
    for (const distance of [SCROLL_BOTTOM_THRESHOLD_PX, SCROLL_BOTTOM_THRESHOLD_PX + 1, 500]) {
      expect(decideScrollFollowOnScroll(metricsWithDistanceFromBottom(distance))).toEqual({
        follow: { paused: true, showToBottom: true, atTop: false },
        command: "none",
      });
    }
  });

  it("reports the top edge for the back-to-top button", () => {
    expect(decideScrollFollowOnScroll(metrics(0)).follow.atTop).toBe(true);
    expect(decideScrollFollowOnScroll(metrics(SCROLL_TOP_THRESHOLD_PX)).follow.atTop).toBe(true);
    expect(decideScrollFollowOnScroll(metrics(SCROLL_TOP_THRESHOLD_PX + 1)).follow.atTop).toBe(false);
  });

  it("changes nothing before the scrollport is mounted", () => {
    expect(decideScrollFollowOnScroll(null)).toEqual(NO_FOLLOW_CHANGE);
  });

  it("does not read a viewport resize as the user scrolling up", () => {
    expect(decideScrollFollowOnScroll(metricsWithDistanceFromBottom(2000), { viewportResizing: true })).toEqual({
      follow: { atTop: false },
      command: "none",
    });
  });

  it("still reports the top edge while the viewport is resizing", () => {
    expect(decideScrollFollowOnScroll(metrics(0), { viewportResizing: true })).toEqual({
      follow: { atTop: true },
      command: "none",
    });
  });

  it("leaves the paused view alone while the viewport is resizing", () => {
    expect(decideScrollFollowOnScroll(null, { viewportResizing: true })).toEqual(NO_FOLLOW_CHANGE);
  });
});

describe("decideScrollFollowOnViewportResize", () => {
  it("re-sticks to the bottom once the keyboard has hidden: a taller viewport", () => {
    expect(decideScrollFollowOnViewportResize({ paused: false, heightBefore: 400, heightAfter: 800 })).toEqual({
      follow: { paused: false, showToBottom: false },
      command: "toBottomInstant",
    });
  });

  it("does not treat the shrinking viewport as an upward scroll", () => {
    expect(decideScrollFollowOnViewportResize({ paused: false, heightBefore: 800, heightAfter: 400 })).toEqual({
      follow: { paused: false, showToBottom: false },
      command: "toBottomInstant",
    });
  });

  it("leaves a view the user scrolled up exactly as it was", () => {
    expect(decideScrollFollowOnViewportResize({ paused: true, heightBefore: 400, heightAfter: 800 })).toEqual(
      NO_FOLLOW_CHANGE,
    );
  });

  it("does nothing when the height came back to where it was", () => {
    expect(decideScrollFollowOnViewportResize({ paused: false, heightBefore: 800, heightAfter: 800 })).toEqual(
      NO_FOLLOW_CHANGE,
    );
  });

  it("never pauses, whatever the direction of the change", () => {
    for (const [heightBefore, heightAfter] of [
      [800, 400],
      [400, 800],
      [800, 300],
    ]) {
      expect(decideScrollFollowOnViewportResize({ paused: false, heightBefore, heightAfter }).follow.paused).toBe(
        false,
      );
    }
  });
});

describe("decideScrollFollowOnGrowth", () => {
  it("scrolls to the bottom when the view was at the bottom before growing", () => {
    expect(
      decideScrollFollowOnGrowth(false, {
        heightDelta: 120,
        metrics: metricsWithDistanceFromBottom(120),
        isActive: true,
      }),
    ).toEqual({ follow: { paused: false, showToBottom: false }, command: "toBottomInstant" });
  });

  it("judges the growth against the distance from before it happened", () => {
    const decision = decideScrollFollowOnGrowth(false, {
      heightDelta: 60,
      metrics: metricsWithDistanceFromBottom(90),
      isActive: true,
    });
    expect(decision.command).toBe("toBottomInstant");
  });

  it("does not pull down a view that was scrolled up before the growth", () => {
    expect(
      decideScrollFollowOnGrowth(false, {
        heightDelta: 60,
        metrics: metricsWithDistanceFromBottom(SCROLL_BOTTOM_THRESHOLD_PX + 1 + 60),
        isActive: true,
      }),
    ).toEqual(NO_FOLLOW_CHANGE);
  });

  it("leaves a paused view exactly as it was", () => {
    expect(
      decideScrollFollowOnGrowth(true, {
        heightDelta: 120,
        metrics: metricsWithDistanceFromBottom(120),
        isActive: true,
      }),
    ).toEqual(NO_FOLLOW_CHANGE);
  });

  it("ignores a shrink and a zero delta", () => {
    const grown = metricsWithDistanceFromBottom(120);
    expect(decideScrollFollowOnGrowth(false, { heightDelta: -5, metrics: grown, isActive: true })).toEqual(
      NO_FOLLOW_CHANGE,
    );
    expect(decideScrollFollowOnGrowth(false, { heightDelta: 0, metrics: grown, isActive: true })).toEqual(
      NO_FOLLOW_CHANGE,
    );
  });

  it("ignores a background tab: it has no layout to judge", () => {
    expect(decideScrollFollowOnGrowth(true, { heightDelta: 120, metrics: null, isActive: false })).toEqual(
      NO_FOLLOW_CHANGE,
    );
    expect(decideScrollFollowOnGrowth(false, { heightDelta: 120, metrics: null, isActive: true })).toEqual(
      NO_FOLLOW_CHANGE,
    );
  });
});

describe("decideScrollFollowOnBottom", () => {
  it("resumes following and asks for a smooth scroll", () => {
    expect(decideScrollFollowOnBottom()).toEqual({
      follow: { paused: false, showToBottom: false },
      command: "toBottomSmooth",
    });
  });
});

describe("decideScrollFollowOnTop", () => {
  it("asks for a smooth scroll to the top and decides nothing else", () => {
    expect(decideScrollFollowOnTop()).toEqual({ follow: {}, command: "toTopSmooth" });
  });
});

describe("resolveScrollFollow", () => {
  it("resumes following without a scroll of its own", () => {
    expect(resolveScrollFollow()).toEqual({
      follow: { paused: false, showToBottom: false },
      command: "none",
    });
  });
});

describe("decideEntryScroll", () => {
  it("does nothing while there are no messages", () => {
    expect(decideEntryScroll({ messageCount: 0, pendingScrollToBottom: true, initialScrollDone: false })).toEqual({
      command: "none",
      follow: {},
      pendingScrollToBottom: true,
      initialScrollDone: false,
    });
  });

  it("sticks the first entry to the bottom, instantly", () => {
    expect(decideEntryScroll({ messageCount: 1, pendingScrollToBottom: false, initialScrollDone: false })).toEqual({
      command: "toBottomInstant",
      follow: {},
      pendingScrollToBottom: false,
      initialScrollDone: true,
    });
  });

  it("lands a send at the bottom, instantly, and follows the reply again", () => {
    expect(decideEntryScroll({ messageCount: 4, pendingScrollToBottom: true, initialScrollDone: true })).toEqual({
      command: "toBottomInstant",
      follow: { paused: false, showToBottom: false },
      pendingScrollToBottom: false,
      initialScrollDone: true,
    });
  });

  it("prefers the send landing over the first-entry stick when both apply", () => {
    expect(decideEntryScroll({ messageCount: 1, pendingScrollToBottom: true, initialScrollDone: false })).toEqual({
      command: "toBottomInstant",
      follow: { paused: false, showToBottom: false },
      pendingScrollToBottom: false,
      initialScrollDone: true,
    });
  });

  it("moves nothing on later growth", () => {
    expect(decideEntryScroll({ messageCount: 9, pendingScrollToBottom: false, initialScrollDone: true })).toEqual({
      command: "none",
      follow: {},
      pendingScrollToBottom: false,
      initialScrollDone: true,
    });
  });

  it("consumes the send trigger only once", () => {
    const first = decideEntryScroll({
      messageCount: 2,
      pendingScrollToBottom: true,
      initialScrollDone: true,
    });
    const second = decideEntryScroll({
      messageCount: 3,
      pendingScrollToBottom: first.pendingScrollToBottom,
      initialScrollDone: first.initialScrollDone,
    });
    expect(second).toEqual({
      command: "none",
      follow: {},
      pendingScrollToBottom: false,
      initialScrollDone: true,
    });
  });
});
