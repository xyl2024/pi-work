import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduledTask } from "@/lib/server/scheduler/store";

const mocks = vi.hoisted(() => ({
  runTurnRpcSession: vi.fn(),
  recordRunEnd: vi.fn(),
}));

vi.mock("@/lib/server/turn/rpc-factory", () => ({
  runTurnRpcSession: mocks.runTurnRpcSession,
}));

vi.mock("@/lib/server/scheduler/store", () => ({
  recordRunEnd: mocks.recordRunEnd,
}));

import { runTask } from "@/lib/server/scheduler/runner";

function task(sandboxPolicy: ScheduledTask["sandboxPolicy"]): ScheduledTask {
  return {
    id: "task-1",
    name: "Nightly",
    cron: "0 9 * * *",
    cwd: process.cwd(),
    prompt: "rebuild the cache",
    enabled: true,
    provider: null,
    modelId: null,
    thinkingLevel: null,
    toolNames: null,
    sandboxPolicy,
    maxLifetimeMs: null,
    timezone: "UTC",
    notification: null,
    source: "ui",
    createdAt: 1,
    updatedAt: 1,
    lastRunAt: null,
    nextRunAt: null,
    lastRunStatus: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.runTurnRpcSession.mockResolvedValue({
    status: "completed",
    text: "done",
    hasReply: true,
    error: null,
    stopReason: "end_turn",
    sessionId: "turn-key",
    realSessionId: "real-1",
  });
});

describe("a scheduled run carries the task's sandbox policy", () => {
  it.each([
    { mode: "workspace-write", approval: "ask" },
    { mode: "full-access", approval: "never" },
    { mode: "read-only", approval: "never" },
  ] as const)("passes $mode with approval $approval into the turn session start", async (policy) => {
    await runTask(task({ ...policy }), "run-1");

    expect(mocks.runTurnRpcSession).toHaveBeenCalledTimes(1);
    expect(mocks.runTurnRpcSession.mock.calls[0][0]).toMatchObject({
      cwd: process.cwd(),
      prompt: "rebuild the cache",
      source: "scheduled",
      toolNames: "all",
      sandboxPolicy: policy,
    });
  });
});
