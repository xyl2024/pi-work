import { describe, expect, it } from "vitest";
import { planTurnProcessItems } from "@/components/chat/chat-window/utils";
import type { AnchorAvailability } from "@/lib/shared/chat-anchor-order";

const ALL: AnchorAvailability = {
  structural: () => true,
  live_batch: () => true,
  system_prompt: () => true,
  retry: () => true,
};

describe("planTurnProcessItems", () => {
  it("orders anchors by structural divider, live batch, system prompt, retry, then the process message", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      processMessageIndices: [1],
      anchorIndices: [1],
      availability: ALL,
    });
    expect(steps).toEqual([
      { kind: "live_batch", index: 0 },
      { kind: "system_prompt", index: 0 },
      { kind: "retry", index: 0 },
      { kind: "structural", index: 1 },
      { kind: "live_batch", index: 1 },
      { kind: "system_prompt", index: 1 },
      { kind: "retry", index: 1 },
      { kind: "process", index: 1 },
      { kind: "retry", index: 3 },
    ]);
  });

  it("excludes structural dividers from the user anchor", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      processMessageIndices: [],
      anchorIndices: [0, 1],
      availability: ALL,
    });
    expect(steps.filter((step) => step.kind === "structural" && step.index === 0)).toEqual([]);
    expect(steps.filter((step) => step.kind === "structural" && step.index === 1)).toEqual([
      { kind: "structural", index: 1 },
    ]);
  });

  it("places retries anchored at a process message before that message", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 5,
      processMessageIndices: [1, 3],
      anchorIndices: [1, 3],
      availability: ALL,
    });
    const retryAt1 = steps.findIndex((step) => step.kind === "retry" && step.index === 1);
    const processAt1 = steps.findIndex((step) => step.kind === "process" && step.index === 1);
    expect(retryAt1).toBeGreaterThanOrEqual(0);
    expect(processAt1).toBeGreaterThanOrEqual(0);
    expect(retryAt1).toBeLessThan(processAt1);
  });

  it("keeps retries anchored at the final assistant answer at the end", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 5,
      processMessageIndices: [1, 3],
      anchorIndices: [1, 3],
      availability: ALL,
    });
    expect(steps.at(-1)).toEqual({ kind: "retry", index: 5 });
  });

  it("omits the final answer retry when the anchor has none", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      processMessageIndices: [1],
      anchorIndices: [1],
      availability: { ...ALL, retry: (index) => index !== 3 },
    });
    expect(steps.at(-1)).toEqual({ kind: "process", index: 1 });
  });

  it("keeps retries on a non-process intermediate anchor in timeline order", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 4,
      processMessageIndices: [1],
      anchorIndices: [1, 2],
      availability: { ...ALL, structural: (index) => index === 1, retry: (index) => index === 1 || index === 2 },
    });
    expect(steps.filter((step) => step.index === 2)).toEqual([
      { kind: "live_batch", index: 2 },
      { kind: "system_prompt", index: 2 },
      { kind: "retry", index: 2 },
    ]);
  });

  it("only emits records the availability reports for each anchor", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      processMessageIndices: [1],
      anchorIndices: [1],
      availability: {
        live_batch: (index) => index === 1,
        system_prompt: (index) => index === 0,
        retry: (index) => index === 3,
      },
    });
    expect(steps).toEqual([
      { kind: "system_prompt", index: 0 },
      { kind: "live_batch", index: 1 },
      { kind: "process", index: 1 },
      { kind: "retry", index: 3 },
    ]);
  });

  it("puts the user anchor's batch and retry after the user bubble in rule order", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      processMessageIndices: [1],
      anchorIndices: [1],
      availability: { ...ALL, retry: (index) => index === 0 || index === 1 },
    });
    expect(steps).toEqual([
      { kind: "live_batch", index: 0 },
      { kind: "system_prompt", index: 0 },
      { kind: "retry", index: 0 },
      { kind: "structural", index: 1 },
      { kind: "live_batch", index: 1 },
      { kind: "system_prompt", index: 1 },
      { kind: "retry", index: 1 },
      { kind: "process", index: 1 },
    ]);
  });
});
