import { describe, expect, it, vi } from "vitest";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { readSessionTurn, runPiWorkCall, type PiWorkCallParamsInput } from "@/lib/server/self-tools/pi-work-call";
import type { PlatformCapabilityName } from "@/lib/server/self-tools/platform-capabilities";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { ProposalKind, ProposalTicket } from "@/lib/server/scheduler/proposals";
import type { ScheduledTask } from "@/lib/server/scheduler/store";

const PROPOSED_AT = Date.parse("2026-03-01T04:00:00.000Z");

function ticket(kind: ProposalKind = "create", payload: ProposalTicket["payload"] = {} as ProposalTicket["payload"]): ProposalTicket {
  return {
    proposeId: "proposal-1",
    kind,
    targetId: kind === "create" ? null : (payload as { id: string }).id,
    proposedAt: PROPOSED_AT,
    expiresAt: PROPOSED_AT + 30 * 60 * 1000,
    payload,
    summary:
      kind === "create" ? "【定时任务提案 · 新建】\n名称：喝水提醒" : "【定时任务提案】\n任务：喝水提醒（id task-1）",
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
  const proposeChange = vi.fn(async (kind: ProposalKind, payload: ProposalTicket["payload"]) => ticket(kind, payload));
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

function call(name: PlatformCapabilityName, args: Record<string, unknown> = {}): PiWorkCallParamsInput {
  return { action: "call", name, arguments: args };
}

interface Result {
  content: { type: string; text: string }[];
  details: Record<string, unknown>;
}

async function run(params: PiWorkCallParamsInput, ctx = context("session-1", null)) {
  const { scheduler, proposeChange, commitProposal } = fakeScheduler();
  const result = (await runPiWorkCall(params, scheduler, readSessionTurn(ctx))) as unknown as Result;
  return { result, proposeChange, commitProposal };
}

describe("propose_scheduled_task_change", () => {
  it("把 create 字段交给能力层，并把摘要与 proposeId 交给模型", async () => {
    const { result, proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "create",
        name: "喝水提醒",
        cron: "0 9 * * *",
        cwd: "/repo",
        prompt: "提醒我喝水",
      }),
    );

    expect(proposeChange).toHaveBeenCalledTimes(1);
    const [kind, payload] = proposeChange.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(kind).toBe("create");
    expect(payload).toMatchObject({ name: "喝水提醒", cron: "0 9 * * *", cwd: "/repo", prompt: "提醒我喝水" });

    expect(result.details.capability).toBe("propose_scheduled_task_change");
    expect(result.details.proposeId).toBe("proposal-1");
    expect(result.details.nextRunText).toBe("明天 09:00（2026-03-02 09:00 UTC）");
    expect(result.content[0].text).toContain("喝水提醒");
    expect(result.content[0].text).toContain("proposal-1");
  });

  it("提案的返回文本要求模型完整转述、等答复、被否决就别提交", async () => {
    const { result } = await run(
      call("propose_scheduled_task_change", {
        kind: "create",
        name: "喝水提醒",
        cron: "0 9 * * *",
        cwd: "/repo",
        prompt: "提醒我喝水",
      }),
    );
    const text = result.content[0].text;
    expect(text).toContain("逐行完整转述给用户");
    expect(text).toContain("不要压缩成一句");
    expect(text).toContain("不要省掉权限档位那一行");
    expect(text).toContain("等用户答复之后再调用 commit_scheduled_task_change");
    expect(text).toContain("用户否决就不要提交");
  });

  it("create 的 enabled 真的交给能力层，不止写在参数描述里", async () => {
    const { proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "create",
        name: "喝水提醒",
        cron: "0 9 * * *",
        cwd: "/repo",
        prompt: "提醒我喝水",
        enabled: false,
      }),
    );

    expect(proposeChange.mock.calls[0]).toEqual([
      "create",
      expect.objectContaining({ enabled: false }),
    ]);
  });

  it("create 带上通知目标时原样交给能力层", async () => {
    const notification = {
      onSuccess: true,
      onError: true,
      onTimeout: false,
      channels: [{ type: "wechat", recipientId: "u@im.wechat", channelId: "ch-1" }],
    };
    const { proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "create",
        name: "喝水提醒",
        cron: "0 9 * * *",
        cwd: "/repo",
        prompt: "提醒我喝水",
        notification,
      }),
    );

    expect(proposeChange.mock.calls[0]?.[1]).toMatchObject({ notification });
  });

  it("update 带上通知目标时 patch 里有 notification", async () => {
    const notification = {
      onSuccess: true,
      onError: false,
      onTimeout: false,
      channels: [{ type: "wechat", recipientId: "u@im.wechat", channelId: "ch-1" }],
    };
    const { proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "update",
        taskId: "task-1",
        notification,
      }),
    );

    expect(proposeChange.mock.calls[0]).toEqual(["update", { id: "task-1", notification }]);
  });

  it("set_enabled 省略 enabled 时报 validation，不默默当成恢复", async () => {
    const { result, proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "set_enabled",
        taskId: "task-1",
      }),
    );

    expect(proposeChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toContain("Error [validation]");
    expect(result.details.error).toBe("validation");
  });

  it("set_enabled 只带 id 与目标状态", async () => {
    const { proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "set_enabled",
        taskId: "task-1",
        enabled: false,
      }),
    );
    expect(proposeChange.mock.calls[0]).toEqual(["set_enabled", { id: "task-1", enabled: false }]);
  });

  it("缺 kind 时返回稳定的 validation 文本，不碰能力层", async () => {
    const { result, proposeChange } = await run(call("propose_scheduled_task_change"));
    expect(proposeChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toContain("Error [validation]");
    expect(result.details.error).toBe("validation");
  });
});

describe("commit_scheduled_task_change", () => {
  it("把自己会话的回合信息一起提交", async () => {
    const { result, commitProposal } = await run(
      call("commit_scheduled_task_change", { proposeId: "proposal-1" }),
      context("session-1", "2026-03-01T04:05:00.000Z"),
    );

    expect(commitProposal).toHaveBeenCalledWith("proposal-1", {
      sessionId: "session-1",
      userMessageTimestamps: [Date.parse("2026-03-01T04:05:00.000Z")],
    });
    expect(result.details.taskId).toBe("task-1");
    expect(result.details.source).toBe("agent:session-1");
    expect(result.content[0].text).toContain("已创建");
    expect(result.content[0].text).toContain("下次运行");
  });

  it("没有用户回合时把空列表交给能力层", async () => {
    const { commitProposal } = await run(call("commit_scheduled_task_change", { proposeId: "proposal-1" }));
    expect(commitProposal).toHaveBeenCalledWith("proposal-1", { sessionId: "session-1", userMessageTimestamps: [] });
  });

  it("会话里的每条用户消息的时间戳都交给能力层，由它判断提案后有几条回复", () => {
    const turn = readSessionTurn({
      sessionManager: {
        getSessionId: () => "session-1",
        getEntries: () => [
          { type: "message", id: "e0", parentId: null, timestamp: "2026-03-01T03:00:00.000Z", message: { role: "user", content: "建个提醒" } },
          { type: "message", id: "e1", parentId: "e0", timestamp: "2026-03-01T03:01:00.000Z", message: { role: "assistant", content: "好" } },
          { type: "message", id: "e2", parentId: "e1", timestamp: "2026-03-01T03:02:00.000Z", message: { role: "user", content: "算了不要了" } },
          { type: "message", id: "e3", parentId: "e2", timestamp: "2026-03-01T03:03:00.000Z", message: { role: "user", content: "对了换个名字" } },
        ],
      },
    } as unknown as ExtensionToolContext);

    expect(turn).toEqual({
      sessionId: "session-1",
      userMessageTimestamps: [
        Date.parse("2026-03-01T03:00:00.000Z"),
        Date.parse("2026-03-01T03:02:00.000Z"),
        Date.parse("2026-03-01T03:03:00.000Z"),
      ],
    });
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
      call("propose_scheduled_task_change", { kind: "delete", taskId: "task-1" }),
      scheduler,
      turn,
    )) as unknown as Result;
    expect(proposed.content[0].text).toBe("Error [name_exists]: 已存在同名任务");
    expect(proposed.details.error).toBe("name_exists");

    const committed = (await runPiWorkCall(
      call("commit_scheduled_task_change", { proposeId: "proposal-1" }),
      scheduler,
      turn,
    )) as unknown as Result;
    expect(committed.content[0].text).toBe("Error [proposal_user_turn_missing]: no user message after the proposal");
    expect(committed.details.error).toBe("proposal_user_turn_missing");
  });
});

describe("删除与立即运行的提案与提交", () => {
  it("delete 只带 id，摘要与 proposeId 一起交给模型", async () => {
    const { result, proposeChange } = await run(
      call("propose_scheduled_task_change", { kind: "delete", taskId: "task-1" }),
    );
    expect(proposeChange.mock.calls[0]).toEqual(["delete", { id: "task-1" }]);
    expect(result.details.kind).toBe("delete");
    expect(result.details.proposeId).toBe("proposal-1");
    expect(result.content[0].text).toContain("喝水提醒");
  });

  it("run_now 只带 id", async () => {
    const { proposeChange, result } = await run(
      call("propose_scheduled_task_change", {
        kind: "run_now",
        taskId: "task-1",
      }),
    );
    expect(proposeChange.mock.calls[0]).toEqual(["run_now", { id: "task-1" }]);
    expect(result.details.kind).toBe("run_now");
  });

  it("删掉的提交回一句话，不带任务详情", async () => {
    const scheduler = {
      commitProposal: vi.fn(() => ({ kind: "delete" as const, task: null, runId: null, source: "agent:session-1" })),
    } as unknown as SchedulerCapability;
    const result = (await runPiWorkCall(
      call("commit_scheduled_task_change", { proposeId: "proposal-1" }),
      scheduler,
      readSessionTurn(context("session-1", "2026-03-01T04:05:00.000Z")),
    )) as unknown as Result;

    expect(result.content[0].text).toContain("已删除");
    expect(result.content[0].text).not.toContain("下次运行");
    expect(result.details.taskId).toBeNull();
    expect(result.details.runId).toBeNull();
  });

  it("立即运行的提交把任务名与 run id 回给模型", async () => {
    const scheduler = {
      commitProposal: vi.fn(() => ({
        kind: "run_now" as const,
        task: task(),
        runId: "run-9",
        source: "agent:session-1",
      })),
    } as unknown as SchedulerCapability;
    const result = (await runPiWorkCall(
      call("commit_scheduled_task_change", { proposeId: "proposal-1" }),
      scheduler,
      readSessionTurn(context("session-1", "2026-03-01T04:05:00.000Z")),
    )) as unknown as Result;

    expect(result.content[0].text).toContain("已立即运行");
    expect(result.content[0].text).toContain("喝水提醒");
    expect(result.content[0].text).toContain("run-9");
    expect(result.details.runId).toBe("run-9");
    expect(result.details.taskId).toBe("task-1");
  });

  it("任务不存在时把 not_found 原样传给模型", async () => {
    const scheduler = {
      proposeChange: vi.fn(async () => {
        throw Object.assign(new Error("Scheduled task not found: ghost"), { code: "not_found" });
      }),
    } as unknown as SchedulerCapability;
    const result = (await runPiWorkCall(
      call("propose_scheduled_task_change", { kind: "run_now", taskId: "ghost" }),
      scheduler,
      readSessionTurn(context("session-1", null)),
    )) as unknown as Result;

    expect(result.content[0].text).toBe("Error [not_found]: Scheduled task not found: ghost");
    expect(result.details.error).toBe("not_found");
    expect(result.details.proposeId).toBe("");
  });
});

describe("改任务的参数面", () => {
  it("只传要改的那一项时 patch 里没有别的键", async () => {
    const { proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "update",
        taskId: "task-1",
        cron: "30 21 * * *",
      }),
    );

    expect(proposeChange.mock.calls[0]).toEqual(["update", { id: "task-1", cron: "30 21 * * *" }]);
  });

  it("clearFields 把要清空的项变成显式 null 交给能力层", async () => {
    const { proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "update",
        taskId: "task-1",
        clearFields: ["toolNames", "notification", "maxLifetimeMs"],
      }),
    );

    expect(proposeChange.mock.calls[0]).toEqual([
      "update",
      { id: "task-1", toolNames: null, notification: null, maxLifetimeMs: null },
    ]);
  });

  it("clearFields 里的 model 同时清掉 provider 与 modelId", async () => {
    const { proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "update",
        taskId: "task-1",
        clearFields: ["model", "thinkingLevel"],
      }),
    );

    expect(proposeChange.mock.calls[0]).toEqual([
      "update",
      { id: "task-1", provider: null, modelId: null, thinkingLevel: null },
    ]);
  });

  it("同一项既要设置又要清空时报 validation，不碰能力层", async () => {
    const { result, proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "update",
        taskId: "task-1",
        toolNames: ["read"],
        clearFields: ["toolNames"],
      }),
    );

    expect(proposeChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toContain("Error [validation]");
    expect(result.details.error).toBe("validation");
  });

  it("clearFields 与非 update 的 kind 一起用时报 validation", async () => {
    const { result, proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "create",
        name: "喝水提醒",
        cron: "0 9 * * *",
        cwd: "/repo",
        prompt: "提醒我喝水",
        clearFields: ["toolNames"],
      }),
    );

    expect(proposeChange).not.toHaveBeenCalled();
    expect(result.details.error).toBe("validation");
  });

  it("启停只走 set_enabled，update 带 enabled 时被拒绝", async () => {
    const { result, proposeChange } = await run(
      call("propose_scheduled_task_change", {
        kind: "update",
        taskId: "task-1",
        enabled: false,
      }),
    );

    expect(proposeChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toContain("Error [validation]");
    expect(result.content[0].text).toContain("set_enabled");
  });
});
