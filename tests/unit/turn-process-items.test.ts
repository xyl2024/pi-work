import { describe, expect, it } from "vitest";
import { planTurnProcessItems } from "@/components/chat/chat-window/utils";

describe("planTurnProcessItems", () => {
  it("orders anchors by structural divider, live batch, system prompt, retry, then the process message", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      visibleProcessIndices: [1],
      structuralIndices: [1],
    });
    expect(steps).toEqual([
      { kind: "live_batch", index: 0 },
      { kind: "system_prompt", index: 0 },
      { kind: "structural", index: 1 },
      { kind: "live_batch", index: 1 },
      { kind: "system_prompt", index: 1 },
      { kind: "retry", index: 1 },
      { kind: "process", index: 1 },
      { kind: "retry", index: 3 },
    ]);
  });

  it("places retries anchored at a process message before that message", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 5,
      visibleProcessIndices: [1, 3],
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
      visibleProcessIndices: [1, 3],
    });
    expect(steps.at(-1)).toEqual({ kind: "retry", index: 5 });
  });

  it("puts the user anchor's batch and retry after the user bubble in rule order", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      visibleProcessIndices: [1],
      structuralIndices: [0, 1],
      retryIndices: [0, 1],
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

  it("does not emit a retry step for the user anchor", () => {
    const steps = planTurnProcessItems({
      userIdx: 2,
      finalAssistantIdx: 4,
      visibleProcessIndices: [],
    });
    expect(steps.filter((step) => step.index === 2 && step.kind === "retry")).toEqual([]);
  });

  it("keeps a process anchor whose retry is absent on the anchor's own steps", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      visibleProcessIndices: [1],
      retryIndices: [],
    });
    expect(steps).toEqual([
      { kind: "live_batch", index: 0 },
      { kind: "system_prompt", index: 0 },
      { kind: "live_batch", index: 1 },
      { kind: "system_prompt", index: 1 },
      { kind: "process", index: 1 },
      { kind: "retry", index: 3 },
    ]);
  });

  it("passes extra anchors through without turning them into process steps", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      visibleProcessIndices: [1],
      anchorIndexes: [2],
    });
    expect(steps).toEqual([
      { kind: "live_batch", index: 0 },
      { kind: "system_prompt", index: 0 },
      { kind: "live_batch", index: 1 },
      { kind: "system_prompt", index: 1 },
      { kind: "retry", index: 1 },
      { kind: "process", index: 1 },
      { kind: "live_batch", index: 2 },
      { kind: "retry", index: 3 },
    ]);
  });
});
