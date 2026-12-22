import { describe, expect, it } from "vitest";
import {
  DIVIDER_ORDER,
  orderAnchorDividers,
  planAnchorRange,
  planRoundAnchors,
  planStreamingTailItems,
  planTurnAnchorItems,
  remainingAnchors,
  sortByDividerOrder,
  type AnchorAvailability,
} from "@/lib/shared/chat-anchor-order";
import { buildTimelineDividers, buildChatTimeline } from "@/lib/shared/chat-timeline";
import type { AgentMessage } from "@/lib/shared/types";

const ALL: AnchorAvailability = {
  structural: () => true,
  system_prompt: () => true,
  live_batch: () => true,
  retry: () => true,
};

const user = (text: string): AgentMessage => ({ role: "user", content: text });

const assistant = (text: string): AgentMessage => ({
  role: "assistant",
  content: [{ type: "text", text }],
  model: "test-model",
  provider: "test-provider",
});

function timelineOf(messages: AgentMessage[]) {
  return buildChatTimeline({
    messages,
    entryIds: messages.map((_, index) => `e${index}`),
    entryTimestamps: messages.map((_, index) => 1000 + index),
  });
}

describe("DIVIDER_ORDER", () => {
  it("keeps structural dividers before system prompt batches before model retries", () => {
    expect(DIVIDER_ORDER.compaction).toBeLessThan(DIVIDER_ORDER.change);
    expect(DIVIDER_ORDER.change).toBeLessThan(DIVIDER_ORDER.system_prompt);
    expect(DIVIDER_ORDER.system_prompt).toBeLessThan(DIVIDER_ORDER.model_retry);
  });

  it("sorts an anchor bucket structurally", () => {
    const buckets = orderAnchorDividers([
      { kind: "model_retry", retry: { entryId: "r1", attempt: 1, maxAttempts: 3, delayMs: 1000, errorMessage: "x" } },
      {
        kind: "system_prompt",
        change: { entryId: "s1", data: { version: 1, initial: true, channel: "default", segments: [] } },
      },
      { kind: "change", marker: { kind: "model", entryId: "c1", provider: "p", modelId: "m" } },
      { kind: "compaction", point: { entryId: "k1", summary: "s", tokensBefore: 100 } },
    ]);
    expect(buckets.structural.map((divider) => divider.kind)).toEqual(["compaction", "change"]);
    expect(buckets.systemPromptChanges.map((change) => change.entryId)).toEqual(["s1"]);
    expect(buckets.modelRetries.map((retry) => retry.entryId)).toEqual(["r1"]);
  });

  it("sorts dividers from the shared timeline order", () => {
    const timeline = timelineOf([user("one"), assistant("done")]);
    const dividers = buildTimelineDividers({
      timeline,
      entryIds: ["e0", "e1"],
      systemPromptChanges: [
        {
          entryId: "s1",
          data: { version: 1, initial: true, channel: "default", segments: [] },
          beforeMessageEntryId: "e1",
        },
      ],
      modelRetries: [
        { entryId: "r1", attempt: 1, maxAttempts: 3, delayMs: 1000, errorMessage: "x", beforeMessageEntryId: "e1" },
      ],
    });
    const bucket = [...(dividers.beforeVisible.get(1) ?? [])];
    expect(sortByDividerOrder(bucket.reverse()).map((divider) => divider.kind)).toEqual([
      "system_prompt",
      "model_retry",
    ]);
  });
});

describe("planAnchorRange", () => {
  it("orders a single anchor as structural, live batch, system prompt, retry, message", () => {
    const plan = planAnchorRange({ windowStartVisibleIndex: 0, anchors: [2], includeMessage: true, availability: ALL });
    expect(plan.items).toEqual([
      { kind: "structural", anchorIndex: 2 },
      { kind: "live_batch", anchorIndex: 2 },
      { kind: "system_prompt", anchorIndex: 2 },
      { kind: "retry", anchorIndex: 2 },
      { kind: "message", anchorIndex: 2 },
    ]);
  });

  it("only emits kinds the caller asked for", () => {
    const plan = planAnchorRange({
      windowStartVisibleIndex: 0,
      anchors: [1],
      availability: {
        system_prompt: () => true,
        retry: () => true,
      },
    });
    expect(plan.items).toEqual([
      { kind: "system_prompt", anchorIndex: 1 },
      { kind: "retry", anchorIndex: 1 },
    ]);
  });

  it("excludes anchors before the window start from items and reports them", () => {
    const plan = planAnchorRange({
      windowStartVisibleIndex: 5,
      anchors: [1, 3, 5, 7],
      includeMessage: true,
      availability: {
        retry: () => true,
      },
    });
    expect(plan.excludedAnchors).toEqual([1, 3]);
    expect(plan.includedAnchors).toEqual([5, 7]);
    expect(plan.items).toEqual([
      { kind: "retry", anchorIndex: 5 },
      { kind: "message", anchorIndex: 5 },
      { kind: "retry", anchorIndex: 7 },
      { kind: "message", anchorIndex: 7 },
    ]);
  });

  it("keeps the timeline tail anchor eligible even without a message", () => {
    const plan = planAnchorRange({
      windowStartVisibleIndex: 2,
      anchors: [4],
      availability: {
        live_batch: () => true,
        retry: () => true,
      },
    });
    expect(plan.items).toEqual([
      { kind: "live_batch", anchorIndex: 4 },
      { kind: "retry", anchorIndex: 4 },
    ]);
  });
});

describe("planTurnAnchorItems", () => {
  it("keeps structural dividers first and models the message as the last kind", () => {
    const plan = planTurnAnchorItems({
      windowStartVisibleIndex: 0,
      anchors: [0, 1],
      includeMessage: true,
      availability: {
        structural: () => true,
        live_batch: () => true,
        system_prompt: () => true,
        retry: () => true,
      },
    });
    expect(plan.items).toEqual([
      { kind: "structural", anchorIndex: 0 },
      { kind: "live_batch", anchorIndex: 0 },
      { kind: "system_prompt", anchorIndex: 0 },
      { kind: "retry", anchorIndex: 0 },
      { kind: "message", anchorIndex: 0 },
      { kind: "structural", anchorIndex: 1 },
      { kind: "live_batch", anchorIndex: 1 },
      { kind: "system_prompt", anchorIndex: 1 },
      { kind: "retry", anchorIndex: 1 },
      { kind: "message", anchorIndex: 1 },
    ]);
  });

  it("only emits the kinds the caller asks for", () => {
    const plan = planTurnAnchorItems({
      windowStartVisibleIndex: 0,
      anchors: [1],
      availability: {
        system_prompt: () => true,
        retry: () => true,
      },
    });
    expect(plan.items).toEqual([
      { kind: "system_prompt", anchorIndex: 1 },
      { kind: "retry", anchorIndex: 1 },
    ]);
  });
});

describe("planStreamingTailItems", () => {
  it("orders a pending batch before a pending retry at the streaming tail", () => {
    expect(planStreamingTailItems({ tailAnchorIndex: 3, hasLiveBatch: true, hasRetry: true })).toEqual([
      { kind: "live_batch", anchorIndex: 3 },
      { kind: "retry", anchorIndex: 3 },
    ]);
  });

  it("emits only the kinds that have pending records at the tail", () => {
    expect(planStreamingTailItems({ tailAnchorIndex: 3, hasLiveBatch: false, hasRetry: true })).toEqual([
      { kind: "retry", anchorIndex: 3 },
    ]);
    expect(planStreamingTailItems({ tailAnchorIndex: 3, hasLiveBatch: true, hasRetry: false })).toEqual([
      { kind: "live_batch", anchorIndex: 3 },
    ]);
    expect(planStreamingTailItems({ tailAnchorIndex: 3, hasLiveBatch: false, hasRetry: false })).toEqual([]);
  });

  it("keeps the tail order once the next message lands at the same anchor", () => {
    const tailKinds = planStreamingTailItems({ tailAnchorIndex: 2, hasLiveBatch: true, hasRetry: true }).map(
      (item) => item.kind,
    );
    expect(tailKinds).toEqual(["live_batch", "retry"]);

    const landedKinds = planAnchorRange({
      windowStartVisibleIndex: 0,
      anchors: [2],
      includeMessage: true,
      availability: { live_batch: () => true, system_prompt: () => true, retry: () => true },
    }).items.map((item) => item.kind);
    expect(landedKinds).toEqual(["live_batch", "system_prompt", "retry", "message"]);
  });

  it("keeps the same batch-before-retry order as the reloaded persisted anchor", () => {
    const tailKinds = planStreamingTailItems({ tailAnchorIndex: 2, hasLiveBatch: true, hasRetry: true }).map(
      (item) => item.kind,
    );
    expect(tailKinds.indexOf("live_batch")).toBeLessThan(tailKinds.indexOf("retry"));

    const reloaded = orderAnchorDividers([
      { kind: "model_retry", retry: { entryId: "r1", attempt: 1, maxAttempts: 3, delayMs: 1000, errorMessage: "x" } },
      {
        kind: "system_prompt",
        change: { entryId: "s1", data: { version: 1, initial: true, channel: "default", segments: [] } },
      },
    ]);
    expect(reloaded.systemPromptChanges.map((change) => change.entryId)).toEqual(["s1"]);
    expect(reloaded.modelRetries.map((retry) => retry.entryId)).toEqual(["r1"]);
  });
});

describe("planRoundAnchors", () => {
  it("orders anchors by visible order and reports windowed-out ones", () => {
    const plan = planRoundAnchors({
      windowStartVisibleIndex: 2,
      anchors: [7, 1, 3, 1, 9],
      availability: {
        retry: () => true,
      },
    });
    expect(plan.excludedAnchors).toEqual([1]);
    expect(plan.includedAnchors).toEqual([3, 7, 9]);
    expect(plan.items).toEqual([
      { kind: "retry", anchorIndex: 3 },
      { kind: "retry", anchorIndex: 7 },
      { kind: "retry", anchorIndex: 9 },
    ]);
  });

  it("reports anchors consumed inside the window so only leftovers remain", () => {
    const plan = planRoundAnchors({
      windowStartVisibleIndex: 3,
      anchors: [1, 3, 7],
      availability: {
        retry: () => true,
      },
    });
    expect(plan.excludedAnchors).toEqual([1]);
    expect(remainingAnchors(plan, [3])).toEqual([7]);
  });
});
