import { describe, expect, it } from "vitest";
import {
  TRANSCRIPT_WINDOW_BATCH_SIZE,
  TRANSCRIPT_WINDOW_PREPEND_TRIGGER_PX,
  decidePrepend,
  prependScrollCorrection,
  prependWindowStart,
  resolveTranscriptWindow,
  revealWindowStart,
  turnStartVisibleIndices,
  type TranscriptWindow,
} from "@/lib/shared/transcript-window";
import type { AgentMessage } from "@/lib/shared/types";

function turns(...starts: number[]): readonly number[] {
  return starts;
}

function windowOf(startVisibleIndex: number, visibleCount: number): TranscriptWindow {
  const start = Math.min(startVisibleIndex, visibleCount);
  return {
    startVisibleIndex: start,
    endVisibleIndex: visibleCount - 1,
    itemCount: visibleCount - start,
    canPrepend: start > 0,
  };
}

const EVERY_THIRD_TURN = turns(0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30);

describe("turnStartVisibleIndices", () => {
  it("collects the visible index of every user message, plus the transcript start", () => {
    const roles = ["assistant", "user", "assistant", "assistant", "user", "assistant"] as const;
    const messages = roles.map((role) => ({ role }) as unknown as AgentMessage);

    expect(turnStartVisibleIndices(messages, (sessionIndex) => sessionIndex)).toEqual([0, 1, 4]);
  });

  it("maps session indices through the timeline when rows are hidden", () => {
    const roles = ["user", "toolResult", "assistant", "user", "assistant"] as const;
    const messages = roles.map((role) => ({ role }) as unknown as AgentMessage);
    const visibleOffset = [0, 1, 1, 2, 3, 4];

    expect(turnStartVisibleIndices(messages, (sessionIndex) => visibleOffset[sessionIndex])).toEqual([0, 2]);
  });

  it("has nothing to anchor when the transcript is empty", () => {
    expect(turnStartVisibleIndices([], () => 0)).toEqual([]);
  });
});

describe("resolveTranscriptWindow", () => {
  it("keeps a short transcript whole and reports no earlier page", () => {
    const result = resolveTranscriptWindow({
      visibleCount: 12,
      turnStartVisibleIndices: EVERY_THIRD_TURN,
      windowStartVisibleIndex: null,
    });

    expect(result).toEqual(windowOf(0, 12));
    expect(result.canPrepend).toBe(false);
  });

  it("renders only the recent batch on first paint, snapped back to a turn start", () => {
    const result = resolveTranscriptWindow({
      visibleCount: 200,
      turnStartVisibleIndices: turns(0, 30, 60, 90, 120, 150, 180),
      windowStartVisibleIndex: null,
    });

    expect(result).toEqual(windowOf(120, 200));
    expect(result.endVisibleIndex).toBe(199);
    expect(result.canPrepend).toBe(true);
  });

  it("renders at least the batch size when the turn boundary overshoots", () => {
    const result = resolveTranscriptWindow({
      visibleCount: 100,
      turnStartVisibleIndices: turns(0, 10, 20, 30, 44, 70),
      windowStartVisibleIndex: null,
      batchSize: 60,
    });

    expect(result.startVisibleIndex).toBe(30);
    expect(result.itemCount).toBe(70);
  });

  it("starts at zero when the batch already reaches the transcript start", () => {
    const result = resolveTranscriptWindow({
      visibleCount: 70,
      turnStartVisibleIndices: turns(0, 25, 50),
      windowStartVisibleIndex: null,
    });

    expect(result).toEqual(windowOf(0, 70));
  });

  it("prepends one batch before an explicit window start", () => {
    const result = resolveTranscriptWindow({
      visibleCount: 200,
      turnStartVisibleIndices: turns(0, 30, 60, 90, 120, 150, 180),
      windowStartVisibleIndex: 120,
    });

    expect(result.startVisibleIndex).toBe(60);
    expect(result.itemCount).toBe(140);
  });

  it("clamps a stale window start left over from a longer transcript", () => {
    const result = resolveTranscriptWindow({
      visibleCount: 40,
      turnStartVisibleIndices: turns(0, 20),
      windowStartVisibleIndex: 180,
    });

    expect(result.startVisibleIndex).toBe(0);
    expect(result.itemCount).toBe(40);
  });

  it("has an empty window when there is nothing to render", () => {
    expect(
      resolveTranscriptWindow({
        visibleCount: 0,
        turnStartVisibleIndices: [],
        windowStartVisibleIndex: null,
      }),
    ).toEqual({ startVisibleIndex: 0, endVisibleIndex: -1, itemCount: 0, canPrepend: false });
  });

  it("uses the default batch size", () => {
    expect(TRANSCRIPT_WINDOW_BATCH_SIZE).toBe(60);
    const result = resolveTranscriptWindow({
      visibleCount: 500,
      turnStartVisibleIndices: turns(0, 100, 200, 300, 400),
      windowStartVisibleIndex: null,
    });

    expect(result.startVisibleIndex).toBe(400);
  });
});

describe("prependWindowStart", () => {
  const turnsList = turns(0, 30, 60, 90, 120, 150, 180);

  it("moves the start one batch earlier, on a turn boundary", () => {
    expect(prependWindowStart(windowOf(120, 200), turnsList)).toBe(60);
  });

  it("never repeats rows already on screen", () => {
    const first = resolveTranscriptWindow({
      visibleCount: 200,
      turnStartVisibleIndices: turnsList,
      windowStartVisibleIndex: null,
    });
    const second = prependWindowStart(first, turnsList) as number;

    expect(second).toBeLessThan(first.startVisibleIndex);
    expect(
      resolveTranscriptWindow({
        visibleCount: 200,
        turnStartVisibleIndices: turnsList,
        windowStartVisibleIndex: second,
      }).startVisibleIndex,
    ).toBeLessThan(second);
  });

  it("walks back to the transcript start and then stops", () => {
    let start = 120;
    const steps: number[] = [];
    while (true) {
      const next = prependWindowStart(windowOf(start, 200), turnsList);
      if (next === null) break;
      start = next;
      steps.push(next);
    }

    expect(steps).toEqual([60, 0]);
    expect(start).toBe(0);
  });

  it("has nothing earlier at the transcript start", () => {
    expect(prependWindowStart(windowOf(0, 200), turnsList)).toBeNull();
  });
});

describe("revealWindowStart", () => {
  const turnsList = turns(0, 30, 60, 90, 120, 150, 180);

  it("opens the window back to the turn holding a jump target", () => {
    expect(revealWindowStart(windowOf(120, 200), turnsList, 75)).toBe(60);
  });

  it("aligns an exact turn start with itself", () => {
    expect(revealWindowStart(windowOf(120, 200), turnsList, 90)).toBe(90);
  });

  it("leaves an already rendered target alone", () => {
    expect(revealWindowStart(windowOf(120, 200), turnsList, 160)).toBeNull();
    expect(revealWindowStart(windowOf(120, 200), turnsList, 120)).toBeNull();
  });

  it("opens from the initial window when nothing was scrolled yet", () => {
    expect(revealWindowStart(windowOf(180, 200), turnsList, 20)).toBe(0);
  });
});

describe("decidePrepend", () => {
  it("loads more once the viewport is within the trigger distance of the top", () => {
    expect(decidePrepend(windowOf(120, 200), 0)).toBe(true);
    expect(decidePrepend(windowOf(120, 200), TRANSCRIPT_WINDOW_PREPEND_TRIGGER_PX)).toBe(true);
    expect(decidePrepend(windowOf(120, 200), TRANSCRIPT_WINDOW_PREPEND_TRIGGER_PX + 1)).toBe(false);
  });

  it("stays idle when the whole transcript is already rendered", () => {
    expect(decidePrepend(windowOf(0, 200), 0)).toBe(false);
  });
});

describe("prependScrollCorrection", () => {
  it("is the height added above the viewport", () => {
    expect(prependScrollCorrection(4000, 5320)).toBe(1320);
    expect(prependScrollCorrection(4000, 4000)).toBe(0);
  });
});
