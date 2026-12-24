import { describe, expect, it } from "vitest";
import {
  SCROLL_BOTTOM_THRESHOLD_PX,
  SCROLL_TOP_THRESHOLD_PX,
  ScrollFollow,
  TOUCH_PAUSE_THRESHOLD_PX,
  decideEntryScroll,
  distanceFromBottom,
  hasScrollableOverflow,
  isAtExactBottom,
  isAtTop,
  isNearBottom,
  isUpwardTouchScroll,
  scrollFloor,
  touchScrollUpDistancePx,
  type ScrollMetrics,
} from "@/lib/shared/scroll-follow";

function metrics(scrollTop: number, scrollHeight = 5000, clientHeight = 600): ScrollMetrics {
  return { scrollHeight, scrollTop, clientHeight };
}

function atDistance(distance: number, scrollHeight = 5000, clientHeight = 600): ScrollMetrics {
  return metrics(scrollHeight - clientHeight - distance, scrollHeight, clientHeight);
}

describe("scroll geometry", () => {
  it("computes the clamped floor and distance from it", () => {
    expect(scrollFloor(metrics(4000))).toBe(4400);
    expect(scrollFloor(metrics(0, 500, 600))).toBe(0);
    expect(distanceFromBottom(metrics(4000))).toBe(400);
    expect(distanceFromBottom(metrics(4400))).toBe(0);
    expect(distanceFromBottom(metrics(4500))).toBe(0);
  });

  it("treats the near-bottom band as inclusive at the threshold", () => {
    expect(isNearBottom(atDistance(SCROLL_BOTTOM_THRESHOLD_PX))).toBe(true);
    expect(isNearBottom(atDistance(SCROLL_BOTTOM_THRESHOLD_PX + 1))).toBe(false);
    expect(isAtExactBottom(atDistance(0))).toBe(true);
    expect(isAtExactBottom(atDistance(2))).toBe(false);
  });

  it("reports the top edge and real scrollable overflow", () => {
    expect(isAtTop(metrics(0))).toBe(true);
    expect(isAtTop(metrics(SCROLL_TOP_THRESHOLD_PX))).toBe(true);
    expect(isAtTop(metrics(SCROLL_TOP_THRESHOLD_PX + 1))).toBe(false);
    expect(hasScrollableOverflow(metrics(0, 604, 600))).toBe(false);
    expect(hasScrollableOverflow(metrics(0, 605, 600))).toBe(true);
  });
});

describe("touch drag helpers", () => {
  it("reads a pull towards earlier messages as positive scroll-up travel", () => {
    expect(touchScrollUpDistancePx({ touchStartY: 380, touchCurrentY: 400 })).toBe(20);
    expect(touchScrollUpDistancePx({ touchStartY: 400, touchCurrentY: 380 })).toBe(-20);
    expect(touchScrollUpDistancePx({ touchStartY: 400, touchCurrentY: 400 })).toBe(0);
  });

  it("only pauses past the scroll-up threshold", () => {
    expect(isUpwardTouchScroll({ touchStartY: 400, touchCurrentY: 400 + TOUCH_PAUSE_THRESHOLD_PX })).toBe(false);
    expect(isUpwardTouchScroll({ touchStartY: 400, touchCurrentY: 400 + TOUCH_PAUSE_THRESHOLD_PX + 1 })).toBe(true);
    expect(isUpwardTouchScroll({ touchStartY: 640, touchCurrentY: 100 })).toBe(false);
  });
});

describe("ScrollFollow", () => {
  it("starts pinned to the tail with no scroll reported yet", () => {
    const follow = new ScrollFollow();
    expect(follow.snapshot()).toEqual({
      following: true,
      atTop: true,
      canScroll: false,
      animating: false,
      readerPending: false,
    });
    expect(follow.paused).toBe(false);
  });

  it("lets plain scroll sampling decide follow intent and layout flags", () => {
    const follow = new ScrollFollow();
    const near = follow.handleScroll(atDistance(SCROLL_BOTTOM_THRESHOLD_PX));
    expect(near.state).toMatchObject({ following: true, atTop: false, canScroll: true });
    const far = follow.handleScroll(atDistance(SCROLL_BOTTOM_THRESHOLD_PX + 1));
    expect(far.state).toMatchObject({ following: false, atTop: false, canScroll: true });
    const back = follow.handleScroll(atDistance(0));
    expect(back.state).toMatchObject({ following: true, atTop: false, canScroll: true });
    const top = follow.handleScroll(metrics(0));
    expect(top.state).toMatchObject({ following: false, atTop: true });
    expect(follow.handleScroll(null).command).toBe("none");
  });

  it("keeps user intent untouched while the viewport is resizing", () => {
    const follow = new ScrollFollow();
    follow.handleScroll(atDistance(400));
    const result = follow.handleScroll(atDistance(0), true);
    expect(result.state).toMatchObject({ following: false, atTop: false });
  });

  it("pauses immediately on an upward wheel and waits for the reader to settle", () => {
    const follow = new ScrollFollow();
    const wheel = follow.handleWheel(-1, atDistance(0));
    expect(wheel.command).toBe("none");
    expect(wheel.state).toMatchObject({ following: false, readerPending: true });

    const duringInertia = follow.handleScroll(atDistance(12));
    expect(duringInertia.state).toMatchObject({ following: false, readerPending: true });

    const settledNear = follow.settleReader(atDistance(12));
    expect(settledNear.state).toMatchObject({ following: true, readerPending: false });

    follow.handleWheel(-1, atDistance(0));
    follow.handleScroll(atDistance(200));
    expect(follow.settleReader(atDistance(200)).state).toMatchObject({ following: false, readerPending: false });
  });

  it("does not change intent on a downward wheel and lets the floor resume it", () => {
    const follow = new ScrollFollow();
    follow.handleScroll(atDistance(300));
    expect(follow.handleWheel(120).state.following).toBe(false);
    expect(follow.handleScroll(atDistance(0)).state.following).toBe(true);
  });

  it("pauses on an upward touch drag and keeps pending while the finger is down", () => {
    const follow = new ScrollFollow();
    const started = follow.handleReaderUp(atDistance(0));
    expect(started.state).toMatchObject({ following: false, readerPending: true });
    expect(follow.handleScroll(atDistance(5)).state.following).toBe(false);
    expect(follow.handleScroll(atDistance(0)).state).toMatchObject({ following: true, readerPending: false });
  });

  it("interrupts a native smooth animation on upward reader input", () => {
    const follow = new ScrollFollow();
    follow.handleToBottom(atDistance(400));
    expect(follow.animating).toBe(true);
    const wheel = follow.handleWheel(-1);
    expect(wheel.command).toBe("cancelSmooth");
    expect(wheel.state).toMatchObject({ following: false, animating: false, readerPending: true });

    follow.handleToBottom(atDistance(400));
    const touch = follow.handleReaderUp();
    expect(touch.command).toBe("cancelSmooth");
    expect(touch.state).toMatchObject({ following: false, animating: false, readerPending: true });
  });

  it("keeps following intent while a smooth scroll to the bottom is in flight", () => {
    const follow = new ScrollFollow();
    follow.handlePause(atDistance(400));
    const click = follow.handleToBottom(atDistance(400));
    expect(click).toMatchObject({ command: "toBottomSmooth" });
    expect(click.state).toMatchObject({ following: true, animating: true, readerPending: false });

    const progress = follow.handleScroll(atDistance(250));
    expect(progress.state).toMatchObject({ following: true, animating: true });

    const arrival = follow.handleScroll(atDistance(0));
    expect(arrival.state).toMatchObject({ following: true, animating: false });
  });

  it("lands instantly when already inside the near-bottom band", () => {
    const follow = new ScrollFollow();
    follow.handlePause(atDistance(10));
    const result = follow.handleToBottom(atDistance(10));
    expect(result.command).toBe("toBottomInstant");
    expect(result.state).toMatchObject({ following: true, animating: false });
  });

  it("does nothing to move when already at the floor", () => {
    const follow = new ScrollFollow();
    expect(follow.handleToBottom(atDistance(0)).command).toBe("none");
    expect(follow.handleToBottom(atDistance(0)).state.animating).toBe(false);
  });

  it("cancels a retargeted animation when the floor is already reached", () => {
    const follow = new ScrollFollow();
    follow.handleToTop(atDistance(0));
    expect(follow.animating).toBe(true);
    const result = follow.handleToBottom(atDistance(0));
    expect(result.command).toBe("cancelSmooth");
    expect(result.state).toMatchObject({ following: true, animating: false });
  });

  it("retargets an in-flight bottom animation when content grows", () => {
    const follow = new ScrollFollow();
    follow.handleToBottom(atDistance(400));
    const grown = atDistance(520, 5120, 600);
    const retarget = follow.handleHeightIncrease(120, grown, true);
    expect(retarget.command).toBe("toBottomSmooth");
    expect(retarget.state).toMatchObject({ following: true, animating: true });
    expect(follow.handleScroll(metrics(4520, 5120, 600)).state.animating).toBe(false);

    const next = follow.handleHeightIncrease(40, atDistance(40, 5160, 600), true);
    expect(next.command).toBe("toBottomInstant");
  });

  it("follows content growth instantly only while following and not pending", () => {
    const follow = new ScrollFollow();
    expect(follow.handleHeightIncrease(60, atDistance(20), true).command).toBe("toBottomInstant");
    expect(follow.handleHeightIncrease(60, atDistance(20), false).command).toBe("none");
    expect(follow.handleHeightIncrease(0, atDistance(20), true).command).toBe("none");
    expect(follow.handleHeightIncrease(-10, atDistance(20), true).command).toBe("none");

    follow.handleScroll(atDistance(200));
    expect(follow.handleHeightIncrease(60, atDistance(260), true).command).toBe("none");

    follow.handleToBottom(atDistance(200));
    follow.handleWheel(-1);
    expect(follow.handleHeightIncrease(60, atDistance(320), true).command).toBe("none");
  });

  it("smoothly scrolls to the top and leaves follow paused for the whole animation", () => {
    const follow = new ScrollFollow();
    const click = follow.handleToTop(atDistance(0));
    expect(click.command).toBe("toTopSmooth");
    expect(click.state).toMatchObject({ following: false, animating: true });

    const progress = follow.handleScroll(metrics(2000));
    expect(progress.state).toMatchObject({ following: false, animating: true });
    const arrival = follow.handleScroll(metrics(0));
    expect(arrival.state).toMatchObject({ following: false, animating: false, atTop: true });
  });

  it("does not start a top animation when already at the top", () => {
    const follow = new ScrollFollow();
    const result = follow.handleToTop(metrics(0));
    expect(result.command).toBe("none");
    expect(result.state).toMatchObject({ following: false, animating: false, atTop: true });
  });

  it("treats movement away from an animation target as reader interruption", () => {
    const follow = new ScrollFollow();
    follow.handleToBottom(atDistance(400));
    const interrupted = follow.handleScroll(atDistance(600));
    expect(interrupted.state).toMatchObject({ following: false, animating: false });
  });

  it("settles an off-target animation from actual geometry", () => {
    const follow = new ScrollFollow();
    follow.handleToBottom(atDistance(400));
    const arrived = follow.settleAnimation(atDistance(0));
    expect(arrived.state).toMatchObject({ following: true, animating: false });

    follow.handleToBottom(atDistance(400));
    const abandoned = follow.settleAnimation(atDistance(300));
    expect(abandoned.state).toMatchObject({ following: false, animating: false });
  });

  it("re-sticks to the bottom after a viewport height change only while following", () => {
    const follow = new ScrollFollow();
    expect(follow.handleViewportResize(atDistance(10), true)).toMatchObject({ command: "toBottomInstant" });
    expect(follow.handleViewportResize(atDistance(10), false).command).toBe("none");

    follow.handlePause(atDistance(10));
    expect(follow.handleViewportResize(atDistance(10), true).command).toBe("none");
  });

  it("pauses and cancels an animation when the user message grows", () => {
    const follow = new ScrollFollow();
    follow.handleToBottom(atDistance(400));
    const paused = follow.handlePause(atDistance(300));
    expect(paused.command).toBe("cancelSmooth");
    expect(paused.state).toMatchObject({
      following: false,
      animating: false,
      readerPending: false,
    });
  });

  it("samples the current geometry for explicit navigation and drops pending work", () => {
    const follow = new ScrollFollow();
    follow.handleWheel(-1, atDistance(0));
    const far = follow.handleExplicitScroll(atDistance(300));
    expect(far.state).toMatchObject({ following: false, animating: false, readerPending: false });
    const near = follow.handleExplicitScroll(atDistance(0));
    expect(near.state).toMatchObject({ following: true, animating: false, readerPending: false });
  });

  it("lands the entry at the bottom and resumes following when a send requests it", () => {
    const follow = new ScrollFollow();
    follow.handlePause(atDistance(500));
    const sent = follow.handleEntry(atDistance(500), true);
    expect(sent.command).toBe("toBottomInstant");
    expect(sent.state).toMatchObject({ following: true, animating: false, readerPending: false });
  });

  it("returns to the initial following state when the session resets it", () => {
    const follow = new ScrollFollow();
    follow.handleReaderUp(atDistance(400));
    expect(follow.snapshot()).toMatchObject({ following: false, readerPending: true, atTop: false, canScroll: true });
    const reset = follow.reset();
    expect(reset).toEqual({
      state: { following: true, atTop: true, canScroll: false, animating: false, readerPending: false },
      command: "none",
    });
  });

  it("keeps following when the landing scroll event samples grown content", () => {
    const follow = new ScrollFollow();
    const entry = follow.handleEntry(metrics(0), false);
    expect(entry.command).toBe("toBottomInstant");
    const grown = follow.handleScroll(metrics(4400, 5120, 600));
    expect(grown.state.following).toBe(true);
    const growth = follow.handleHeightIncrease(120, metrics(4400, 5120, 600), true);
    expect(growth.command).toBe("toBottomInstant");
    expect(growth.state.following).toBe(true);
  });

  it("still pauses when a reader scrolls up before the landing scroll event", () => {
    const follow = new ScrollFollow();
    follow.handleEntry(metrics(0), false);
    const scrolledUp = follow.handleScroll(metrics(4000, 5000, 600));
    expect(scrolledUp.state.following).toBe(false);
  });

  it("preserves follow intent for the first-entry landing", () => {
    const follow = new ScrollFollow(false);
    const first = follow.handleEntry(atDistance(0), false);
    expect(first.command).toBe("toBottomInstant");
    expect(first.state.following).toBe(false);
  });

  it("reports layout without deciding who owns the scroll", () => {
    const follow = new ScrollFollow();
    const layout = follow.observeLayout(atDistance(300));
    expect(layout.state).toMatchObject({ following: true, atTop: false, canScroll: true });
    expect(layout.command).toBe("none");
  });
});

describe("decideEntryScroll", () => {
  it("does nothing while there are no messages", () => {
    expect(decideEntryScroll({ messageCount: 0, pendingScrollToBottom: true, initialScrollDone: false })).toEqual({
      command: "none",
      followBottom: false,
      pendingScrollToBottom: true,
      initialScrollDone: false,
    });
  });

  it("sticks the first entry to the bottom instantly without changing intent", () => {
    expect(decideEntryScroll({ messageCount: 1, pendingScrollToBottom: false, initialScrollDone: false })).toEqual({
      command: "toBottomInstant",
      followBottom: false,
      pendingScrollToBottom: false,
      initialScrollDone: true,
    });
  });

  it("lands a send at the bottom instantly and resumes following", () => {
    expect(decideEntryScroll({ messageCount: 4, pendingScrollToBottom: true, initialScrollDone: true })).toEqual({
      command: "toBottomInstant",
      followBottom: true,
      pendingScrollToBottom: false,
      initialScrollDone: true,
    });
  });

  it("prefers the send landing over the first-entry stick", () => {
    expect(decideEntryScroll({ messageCount: 1, pendingScrollToBottom: true, initialScrollDone: false })).toEqual({
      command: "toBottomInstant",
      followBottom: true,
      pendingScrollToBottom: false,
      initialScrollDone: true,
    });
  });

  it("moves nothing on later growth and consumes the send trigger once", () => {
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
      followBottom: false,
      pendingScrollToBottom: false,
      initialScrollDone: true,
    });
  });
});
