import { describe, expect, it } from "vitest";
import { planRemainingAnchoredRecords, splitStreamingTailRemainingRecords } from "@/components/chat/chat-window/utils";

describe("planRemainingAnchoredRecords", () => {
  it("keeps anchors before the window start out of the fallback list", () => {
    const records = planRemainingAnchoredRecords({
      windowStartVisibleIndex: 4,
      retryAnchors: [1, 2],
      liveBatchAnchors: [],
    });
    expect(records).toEqual([]);
  });

  it("orders leftovers across anchors by their visible position", () => {
    const records = planRemainingAnchoredRecords({
      windowStartVisibleIndex: 2,
      retryAnchors: [7, 3],
      liveBatchAnchors: [],
    });
    expect(records).toEqual([
      { kind: "retry", anchorIndex: 3 },
      { kind: "retry", anchorIndex: 7 },
    ]);
  });

  it("orders anchors shared by a live batch and a retry as batch first", () => {
    const records = planRemainingAnchoredRecords({
      windowStartVisibleIndex: 0,
      retryAnchors: [5],
      liveBatchAnchors: [5, 1],
    });
    expect(records).toEqual([
      { kind: "live_batch", anchorIndex: 1 },
      { kind: "live_batch", anchorIndex: 5 },
      { kind: "retry", anchorIndex: 5 },
    ]);
  });

  it("keeps the streaming tail anchor and drops anchors before it", () => {
    const records = planRemainingAnchoredRecords({
      windowStartVisibleIndex: 3,
      retryAnchors: [2, 6],
      liveBatchAnchors: [1, 6],
    });
    expect(records).toEqual([
      { kind: "live_batch", anchorIndex: 6 },
      { kind: "retry", anchorIndex: 6 },
    ]);
  });

  it("includes an anchor sitting exactly on the window start", () => {
    const records = planRemainingAnchoredRecords({
      windowStartVisibleIndex: 3,
      retryAnchors: [3],
      liveBatchAnchors: [],
    });
    expect(records).toEqual([{ kind: "retry", anchorIndex: 3 }]);
  });
});

describe("splitStreamingTailRemainingRecords", () => {
  it("puts streaming tail batches before the in-progress process items", () => {
    const records = planRemainingAnchoredRecords({
      windowStartVisibleIndex: 0,
      retryAnchors: [3],
      liveBatchAnchors: [3],
    });
    expect(splitStreamingTailRemainingRecords(records, 3)).toEqual({
      beforeProcess: [{ kind: "live_batch", anchorIndex: 3 }],
      afterProcess: [{ kind: "retry", anchorIndex: 3 }],
    });
  });

  it("keeps anchored batches and tail items after process items", () => {
    const records = planRemainingAnchoredRecords({
      windowStartVisibleIndex: 0,
      retryAnchors: [5],
      liveBatchAnchors: [2, 5],
    });
    expect(splitStreamingTailRemainingRecords(records, 5)).toEqual({
      beforeProcess: [{ kind: "live_batch", anchorIndex: 5 }],
      afterProcess: [
        { kind: "live_batch", anchorIndex: 2 },
        { kind: "retry", anchorIndex: 5 },
      ],
    });
  });

  it("preserves the order of multiple tail batches", () => {
    const records = [
      { kind: "live_batch" as const, anchorIndex: 4 },
      { kind: "live_batch" as const, anchorIndex: 4 },
    ];
    expect(splitStreamingTailRemainingRecords(records, 4)).toEqual({
      beforeProcess: records,
      afterProcess: [],
    });
  });
});
