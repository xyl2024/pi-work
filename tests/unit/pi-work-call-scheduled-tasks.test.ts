import { describe, expect, it, vi } from "vitest";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { readSessionTurn } from "@/lib/server/self-tools/pi-work-call";
import { runPiWorkCall } from "@/lib/server/self-tools/pi-work-call";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { ProposalTicket } from "@/lib/server/scheduler/proposals";
import type { ScheduledTask } from "@/lib/server/scheduler/store";

const PROPOSED_AT = Date.parse("2026-03-01T04:00:00.000Z");

function ticket(): ProposalTicket {
  return {
    proposeId: "proposal-1",
    kind: "create",
    targetId: null,
    proposedAt: PROPOSED_AT,
    expiresAt: PROPOSED_AT + 30 * 60 * 1000,
    payload: { name: "喝水提醒", cron: "0 9 * * *", cwd: "/repo", prompt: "提醒我喝水" },
    summary: "【定时任务提案 · 新建】\n名称：喝水提醒",
    cronText: "每天 09:00",
    nextRunAt: Date.parse("2026-03-02T01:00:00.000Z"),
    nextRunText: "明天 09:00（2026-03-02 09:00 UTC）",
  };
}

function task(): ScheduledTask {
  return {
    id: "task-1",
    name: "喝水提醒",
    cron: "0 9 * * *",
    cwd: "/repo",
    prompt: "提醒我喝水",
    enabled: true,
    provider: null,
    modelId: null,
    thinkingLevel: null,
    toolNames: null,
    permissionMode: "auto_deny",
    maxLifetimeMs: null,
    timezone: "UTC",
    notification: null,
    source: "agent:session-1",
    createdAt: PROPOSED_AT,
    updatedAt: PROPOSED_AT,
    lastRunAt: null,
    nextRunAt: Date.parse("2026-03-02T01:00:00.000Z"),
    lastRunStatus: null,
  };
}

function fakeScheduler() {
  const proposeChange = vi.fn(async () => ticket());
  const commitProposal = vi.fn(() => ({ kind: "create" as const, task: task(), runId: null, source: "agent:session-1" }));
  return {
    scheduler: { proposeChange, commitProposal } as unknown as SchedulerCapability,
    proposeChange,
    commitProposal,
  };
}

function context(sessionId: string, lastUserIso: string | null): ExtensionToolContext {
  return {
    sessionManager: {
      getSessionId: () => sessionId,
      getEntries: () =>
        lastUserIso
          ? [
              { type: "message", id: "e1", parentId: null, timestamp: "2026-03-01T03:00:00.000Z", message: { role: "assistant", content: "好" } },
              { type: "message", id: "e2", parentId: "e1", timestamp: lastUserIso, message: { role: "user", content: "行" } },
            ]
          : [],
    },
  } as unknown as ExtensionToolContext;
}

async function run(params: Record<string, unknown>, ctx = context("session-1", null)) {
  const { scheduler, proposeChange, commitProposal } = fakeScheduler();
  const result = (await runPiWorkCall(params as never, scheduler, readSessionTurn(ctx))) as unknown as {
    content: { type: string; text: string }[];
    details: Record<string, unknown>;
  };
  return { result, proposeChange, commitProposal };
}

describe("propose_scheduled_task_change", () => {
  it("把 create 字段交给能力层，并把摘要与 proposeId 交给模型", async () => {
    const { result, proposeChange } = await run({
      action: "propose_scheduled_task_change",
      kind: "create",
      name: "喝水提醒",
      cron: "0 9 * * *",
      cwd: "/repo",
      prompt: "提醒我喝水",
    });

    expect(proposeChange).toHaveBeenCalledTimes(1);
    const [kind, payload] = proposeChange.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(kind).toBe("create");
    expect(payload).toMatchObject({ name: "喝水提醒", cron: "0 9 * * *", cwd: "/repo", prompt: "提醒我喝水" });

    expect(result.details.action).toBe("propose_scheduled_task_change");
    expect(result.details.proposeId).toBe("proposal-1");
    expect(result.details.nextRunText).toBe("明天 09:00（2026-03-02 09:00 UTC）");
    expect(result.content[0].text).toContain("喝水提醒");
    expect(result.content[0].text).toContain("proposal-1");
  });

  it("set_enabled 只带 id 与目标状态", async () => {
    const { proposeChange } = await run({
      action: "propose_scheduled_task_change",
      kind: "set_enabled",
      taskId: "task-1",
      enabled: false,
    });
    expect(proposeChange.mock.calls[0]).toEqual(["set_enabled", { id: "task-1", enabled: false }]);
  });

  it("缺 kind 时返回稳定的 validation 文本，不碰能力层", async () => {
    const { result, proposeChange } = await run({ action: "propose_scheduled_task_change" });
    expect(proposeChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toContain("Error [validation]");
    expect(result.details.error).toBe("validation");
  });
});

describe("commit_scheduled_task_change", () => {
  it("把自己会话的回合信息一起提交", async () => {
    const { result, commitProposal } = await run(
      { action: "commit_scheduled_task_change", proposeId: "proposal-1" },
      context("session-1", "2026-03-01T04:05:00.000Z"),
    );

    expect(commitProposal).toHaveBeenCalledWith("proposal-1", {
      sessionId: "session-1",
      lastUserMessageAt: Date.parse("2026-03-01T04:05:00.000Z"),
    });
    expect(result.details.taskId).toBe("task-1");
    expect(result.details.source).toBe("agent:session-1");
    expect(result.content[0].text).toContain("已创建");
    expect(result.content[0].text).toContain("下次运行");
  });

  it("没有用户回合时把 null 交给能力层", async () => {
    const { commitProposal } = await run({ action: "commit_scheduled_task_change", proposeId: "proposal-1" });
    expect(commitProposal).toHaveBeenCalledWith("proposal-1", { sessionId: "session-1", lastUserMessageAt: null });
  });
});

describe("错误码映射成文本", () => {
  it("拒绝时文本带 code", async () => {
    const scheduler = {
      proposeChange: vi.fn(async () => {
        throw Object.assign(new Error("已存在同名任务"), { code: "name_exists" });
      }),
      commitProposal: vi.fn(() => {
        throw Object.assign(new Error("no user message after the proposal"), { code: "proposal_user_turn_missing" });
      }),
    } as unknown as SchedulerCapability;
    const turn = readSessionTurn(context("session-1", null));

    const proposed = (await runPiWorkCall(
      { action: "propose_scheduled_task_change", kind: "delete", taskId: "task-1" },
      scheduler,
      turn,
    )) as unknown as { content: { type: string; text: string }[]; details: Record<string, unknown> };
    expect(proposed.content[0].text).toBe("Error [name_exists]: 已存在同名任务");
    expect(proposed.details.error).toBe("name_exists");

    const committed = (await runPiWorkCall(
      { action: "commit_scheduled_task_change", proposeId: "proposal-1" },
      scheduler,
      turn,
    )) as unknown as { content: { type: string; text: string }[]; details: Record<string, unknown> };
    expect(committed.content[0].text).toBe("Error [proposal_user_turn_missing]: no user message after the proposal");
    expect(committed.details.error).toBe("proposal_user_turn_missing");
  });
});

describe("改任务的参数面", () => {
  it("只传要改的那一项时 patch 里没有别的键", async () => {
    const { proposeChange } = await run({
      action: "propose_scheduled_task_change",
      kind: "update",
      taskId: "task-1",
      cron: "30 21 * * *",
    });

    expect(proposeChange.mock.calls[0]).toEqual(["update", { id: "task-1", cron: "30 21 * * *" }]);
  });

  it("clearFields 把要清空的项变成显式 null 交给能力层", async () => {
    const { proposeChange } = await run({
      action: "propose_scheduled_task_change",
      kind: "update",
      taskId: "task-1",
      clearFields: ["toolNames", "notification", "maxLifetimeMs"],
    });

    expect(proposeChange.mock.calls[0]).toEqual([
      "update",
      { id: "task-1", toolNames: null, notification: null, maxLifetimeMs: null },
    ]);
  });

  it("clearFields 里的 model 同时清掉 provider 与 modelId", async () => {
    const { proposeChange } = await run({
      action: "propose_scheduled_task_change",
      kind: "update",
      taskId: "task-1",
      clearFields: ["model", "thinkingLevel"],
    });

    expect(proposeChange.mock.calls[0]).toEqual([
      "update",
      { id: "task-1", provider: null, modelId: null, thinkingLevel: null },
    ]);
  });

  it("同一项既要设置又要清空时报 validation，不碰能力层", async () => {
    const { result, proposeChange } = await run({
      action: "propose_scheduled_task_change",
      kind: "update",
      taskId: "task-1",
      toolNames: ["read"],
      clearFields: ["toolNames"],
    });

    expect(proposeChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toContain("Error [validation]");
    expect(result.details.error).toBe("validation");
  });

  it("clearFields 与非 update 的 kind 一起用时报 validation", async () => {
    const { result, proposeChange } = await run({
      action: "propose_scheduled_task_change",
      kind: "create",
      name: "喝水提醒",
      cron: "0 9 * * *",
      cwd: "/repo",
      prompt: "提醒我喝水",
      clearFields: ["toolNames"],
    });

    expect(proposeChange).not.toHaveBeenCalled();
    expect(result.details.error).toBe("validation");
  });

  it("启停只走 set_enabled，update 带 enabled 时被拒绝", async () => {
    const { result, proposeChange } = await run({
      action: "propose_scheduled_task_change",
      kind: "update",
      taskId: "task-1",
      enabled: false,
    });

    expect(proposeChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toContain("Error [validation]");
    expect(result.content[0].text).toContain("set_enabled");
  });
});
