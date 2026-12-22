import { describe, expect, it } from "vitest";
import { planTurnProcessItems } from "@/components/chat/chat-window/utils";

describe("planTurnProcessItems", () => {
  it("places a retry anchored at a process message before that message", () => {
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

  it("orders the first process step's retry right after its system prompt records", () => {
    const steps = planTurnProcessItems({
      userIdx: 0,
      finalAssistantIdx: 3,
      visibleProcessIndices: [1],
    });
    expect(steps).toEqual([
      { kind: "live_batch", index: 0 },
      { kind: "system_prompt", index: 0 },
      { kind: "live_batch", index: 1 },
      { kind: "system_prompt", index: 1 },
      { kind: "retry", index: 1 },
      { kind: "process", index: 1 },
      { kind: "live_batch", index: 2 },
      { kind: "retry", index: 2 },
      { kind: "retry", index: 3 },
    ]);
  });
});
