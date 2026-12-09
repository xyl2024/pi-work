import { describe, expect, it } from "vitest";
import {
  LONG_PRESS_DURATION_MS,
  LONG_PRESS_MOVE_TOLERANCE_PX,
  createLongPressState,
  reduceLongPress,
  type LongPressState,
} from "@/lib/client/long-press";
import { isTouchCompatMouseEvent, markTouchCompatMouseSuppression } from "@/lib/client/touch-compat";

function pending(): LongPressState {
  return reduceLongPress(createLongPressState(), { type: "start", x: 100, y: 200, at: 1000 });
}

describe("long press state machine", () => {
  it("waits for the full threshold before firing", () => {
    const state = pending();
    expect(state.phase).toBe("pending");

    const early = reduceLongPress(state, { type: "tick", at: 1000 + LONG_PRESS_DURATION_MS - 1 });
    expect(early.phase).toBe("pending");

    const due = reduceLongPress(early, { type: "tick", at: 1000 + LONG_PRESS_DURATION_MS });
    expect(due.phase).toBe("fired");
  });

  it("cancels once the finger leaves the tolerance circle", () => {
    const state = pending();
    const inside = reduceLongPress(state, {
      type: "move",
      x: 100 + LONG_PRESS_MOVE_TOLERANCE_PX,
      y: 200,
    });
    expect(inside.phase).toBe("pending");

    const outside = reduceLongPress(inside, { type: "move", x: 100, y: 200 + LONG_PRESS_MOVE_TOLERANCE_PX + 1 });
    expect(outside.phase).toBe("cancelled");
    expect(reduceLongPress(outside, { type: "tick", at: 9999 }).phase).toBe("cancelled");
  });

  it("cancels on gesture cancel and never fires afterwards", () => {
    const cancelled = reduceLongPress(pending(), { type: "cancel" });
    expect(cancelled.phase).toBe("cancelled");
    expect(reduceLongPress(cancelled, { type: "tick", at: 9999 }).phase).toBe("cancelled");
  });

  it("does not fire twice", () => {
    const fired = reduceLongPress(pending(), { type: "tick", at: 1000 + LONG_PRESS_DURATION_MS });
    expect(fired.phase).toBe("fired");
    expect(reduceLongPress(fired, { type: "tick", at: 9999 }).phase).toBe("fired");
    expect(reduceLongPress(fired, { type: "move", x: 500, y: 500 }).phase).toBe("fired");
  });
});

describe("touch compat mouse suppression", () => {
  it("swallows the mouse events the browser emits right after a long press", () => {
    markTouchCompatMouseSuppression(5_000);
    expect(isTouchCompatMouseEvent(5_000)).toBe(true);
    expect(isTouchCompatMouseEvent(5_400)).toBe(true);
    expect(isTouchCompatMouseEvent(6_000)).toBe(false);
  });
});
