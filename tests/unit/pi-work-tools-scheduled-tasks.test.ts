import { describe, expect, it, vi } from "vitest";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { readSessionTurn, runPiWorkTool } from "@/lib/server/self-tools/pi-work-tools";
import type { PlatformCapabilityName } from "@/lib/server/self-tools/platform-capabilities";
import type { PiWorkTurn } from "@/lib/server/self-tools/scheduled-task-changes";
import type { ChangeKind, ChangeResult, SchedulerCapability } from "@/lib/server/scheduler/capability";
import type {
  SchedulerModelCatalog,
  SchedulerToolOption,
  SchedulerWorkspaceCatalog,
} from "@/lib/server/scheduler/options";
import type { ScheduledTask } from "@/lib/server/scheduler/store";

const AT = Date.parse("2026-03-01T04:00:00.000Z");

const MODEL_CATALOG: SchedulerModelCatalog = {
  available: [{ provider: "anthropic", id: "claude", name: "Claude" }],
  thinkingLevels: { "anthropic:claude": ["off", "high"] },
  defaultModel: { provider: "anthropic", modelId: "claude" },
};

const WORKSPACE_CATALOG: SchedulerWorkspaceCatalog = {
  serverCwd: "/repo",
  roots: [{ path: "/repo", defaultTools: ["read", "bash"], isServerCwd: true }],
};

const TOOL_OPTIONS: SchedulerToolOption[] = [{ name: "read", description: "read a file" }];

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
    sandboxPolicy: { mode: "workspace-write", approval: "ask" },
    maxLifetimeMs: null,
    timezone: "UTC",
    notification: null,
    source: "agent:session-1",
    createdAt: AT,
    updatedAt: AT,
    lastRunAt: null,
    nextRunAt: Date.parse("2026-03-02T01:00:00.000Z"),
    lastRunStatus: null,
  };
}

function changeResult(overrides: Partial<ChangeResult> = {}): ChangeResult {
  return {
    kind: "create",
    task: task(),
    runId: null,
    source: "agent:session-1",
    summary: "【定时任务 · 新建】\n名称：喝水提醒",
    cronText: "每天 09:00",
    nextRunAt: Date.parse("2026-03-02T01:00:00.000Z"),
    nextRunText: "明天 09:00（2026-03-02 09:00 UTC）",
    ...overrides,
  };
}

function fakeScheduler(result: ChangeResult = changeResult()) {
  const applyChange = vi.fn<(kind: ChangeKind, payload: unknown, sessionId: string) => Promise<ChangeResult>>(
    async () => result,
  );
  const listModels = vi.fn(async () => ({ catalog: MODEL_CATALOG, error: null }));
  const listWorkspaces = vi.fn(async () => WORKSPACE_CATALOG);
  const listTools = vi.fn<(cwd: string) => Promise<{ tools: SchedulerToolOption[]; error: string | null }>>(
    async () => ({ tools: TOOL_OPTIONS, error: null }),
  );
  return {
    scheduler: { applyChange, listModels, listWorkspaces, listTools } as unknown as SchedulerCapability,
    applyChange,
    listModels,
    listWorkspaces,
    listTools,
  };
}

function context(sessionId: string): ExtensionToolContext {
  return { sessionManager: { getSessionId: () => sessionId } } as unknown as ExtensionToolContext;
}

type PiWorkCallParamsInput = { action: "call"; name: PlatformCapabilityName; arguments?: Record<string, unknown> };

function runPiWorkCall(
  params: PiWorkCallParamsInput,
  scheduler: SchedulerCapability,
  turn: PiWorkTurn = { sessionId: "" },
) {
  return runPiWorkTool(params.name, params.arguments ?? {}, { scheduler, turn });
}

function call(name: PlatformCapabilityName, args: Record<string, unknown> = {}): PiWorkCallParamsInput {
  return { action: "call", name, arguments: args };
}

interface Result {
  content: { type: string; text: string }[];
  details: Record<string, unknown>;
}

async function run(params: PiWorkCallParamsInput, sessionId = "session-1") {
  const fake = fakeScheduler();
  const result = (await runPiWorkCall(
    params,
    fake.scheduler,
    readSessionTurn(context(sessionId)),
  )) as unknown as Result;
  return { ...fake, result };
}

async function runWith(scheduler: SchedulerCapability, params: PiWorkCallParamsInput): Promise<Result> {
  return (await runPiWorkCall(params, scheduler, { sessionId: "session-1" })) as unknown as Result;
}

const CREATE_ARGS = {
  kind: "create",
  name: "喝水提醒",
  cron: "0 9 * * *",
  cwd: "/repo",
  prompt: "提醒我喝水",
};

describe("change_scheduled_task", () => {
  it("把 create 字段原样交给 applyChange，并带上当前会话", async () => {
    const { applyChange, result } = await run(call("change_scheduled_task", CREATE_ARGS));

    expect(applyChange).toHaveBeenCalledTimes(1);
    const [kind, payload, sessionId] = applyChange.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
      string,
    ];
    expect(kind).toBe("create");
    expect(payload).toMatchObject({ name: "喝水提醒", cron: "0 9 * * *", cwd: "/repo", prompt: "提醒我喝水" });
    expect(sessionId).toBe("session-1");

    expect(result.details.capability).toBe("change_scheduled_task");
    expect(result.details.kind).toBe("create");
    expect(result.details.taskId).toBe("task-1");
    expect(result.details.source).toBe("agent:session-1");
    expect(result.details.nextRunText).toBe("明天 09:00（2026-03-02 09:00 UTC）");
  });

  it("返回文本带摘要与「已生效」，并说明不需要二次确认", async () => {
    const { result } = await run(call("change_scheduled_task", CREATE_ARGS));
    const text = result.content[0].text;

    expect(text).toContain("【定时任务 · 新建】");
    expect(text).toContain("名称：喝水提醒");
    expect(text).toContain("已生效");
    expect(text).toContain("来源 agent:session-1");
    expect(text).toContain("不需要二次确认");
  });

  it("create 的 enabled 真的交给能力层，不止写在参数描述里", async () => {
    const { applyChange } = await run(call("change_scheduled_task", { ...CREATE_ARGS, enabled: false }));

    expect(applyChange.mock.calls[0]?.[1]).toMatchObject({ enabled: false });
  });

  it("create 带上通知目标时原样交给能力层", async () => {
    const notification = {
      onSuccess: true,
      onError: true,
      onTimeout: false,
      channels: [{ type: "wechat", recipientId: "u@im.wechat", channelId: "ch-1" }],
    };
    const { applyChange } = await run(call("change_scheduled_task", { ...CREATE_ARGS, notification }));

    expect(applyChange.mock.calls[0]?.[1]).toMatchObject({ notification });
  });

  it("update 带上通知目标时 patch 里有 notification", async () => {
    const notification = {
      onSuccess: true,
      onError: false,
      onTimeout: false,
      channels: [{ type: "wechat", recipientId: "u@im.wechat", channelId: "ch-1" }],
    };
    const { applyChange } = await run(
      call("change_scheduled_task", { kind: "update", taskId: "task-1", notification }),
    );

    expect(applyChange.mock.calls[0]?.[1]).toEqual({ id: "task-1", notification });
  });

  it("只传要改的那一项时 patch 里没有别的键", async () => {
    const { applyChange } = await run(
      call("change_scheduled_task", { kind: "update", taskId: "task-1", cron: "30 21 * * *" }),
    );

    expect(applyChange.mock.calls[0]?.[1]).toEqual({ id: "task-1", cron: "30 21 * * *" });
  });

  it("clearFields 把要清空的项变成显式 null 交给能力层", async () => {
    const { applyChange } = await run(
      call("change_scheduled_task", {
        kind: "update",
        taskId: "task-1",
        clearFields: ["toolNames", "notification", "maxLifetimeMs"],
      }),
    );

    expect(applyChange.mock.calls[0]?.[1]).toEqual({
      id: "task-1",
      toolNames: null,
      notification: null,
      maxLifetimeMs: null,
    });
  });

  it("clearFields 里的 model 同时清掉 provider 与 modelId", async () => {
    const { applyChange } = await run(
      call("change_scheduled_task", { kind: "update", taskId: "task-1", clearFields: ["model", "thinkingLevel"] }),
    );

    expect(applyChange.mock.calls[0]?.[1]).toEqual({
      id: "task-1",
      provider: null,
      modelId: null,
      thinkingLevel: null,
    });
  });

  it("同一项既要设置又要清空时报 validation，不碰能力层", async () => {
    const { result, applyChange } = await run(
      call("change_scheduled_task", {
        kind: "update",
        taskId: "task-1",
        toolNames: ["read"],
        clearFields: ["toolNames"],
      }),
    );

    expect(applyChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toMatch(/^Error \[validation\]: /);
    expect(result.content[0].text).toContain("field cannot be both set and cleared: toolNames");
    expect(result.details.error).toBe("validation");
  });

  it("clearFields 与非 update 的 kind 一起用时报 validation", async () => {
    const { result, applyChange } = await run(
      call("change_scheduled_task", { ...CREATE_ARGS, clearFields: ["toolNames"] }),
    );

    expect(applyChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toMatch(/^Error \[validation\]: /);
    expect(result.details.error).toBe("validation");
  });

  it("set_enabled 省略 enabled 时报 validation，不默默当成恢复", async () => {
    const { result, applyChange } = await run(call("change_scheduled_task", { kind: "set_enabled", taskId: "task-1" }));

    expect(applyChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toMatch(/^Error \[validation\]: /);
    expect(result.details.error).toBe("validation");
  });

  it("set_enabled 只带 id 与目标状态", async () => {
    const { applyChange } = await run(
      call("change_scheduled_task", { kind: "set_enabled", taskId: "task-1", enabled: false }),
    );

    expect(applyChange.mock.calls[0]?.[1]).toEqual({ id: "task-1", enabled: false });
  });

  it("delete 只带 id，返回的 details 仍是 change_scheduled_task", async () => {
    const fake = fakeScheduler(
      changeResult({ kind: "delete", task: null, summary: "【定时任务 · 删除】\n任务：喝水提醒" }),
    );
    const result = (await runPiWorkCall(
      call("change_scheduled_task", { kind: "delete", taskId: "task-1" }),
      fake.scheduler,
      { sessionId: "session-1" },
    )) as unknown as Result;

    expect(fake.applyChange.mock.calls[0]).toEqual(["delete", { id: "task-1" }, "session-1"]);
    expect(result.details.capability).toBe("change_scheduled_task");
    expect(result.details.kind).toBe("delete");
    expect(result.details.taskId).toBe("task-1");
    expect(result.details.task).toBeNull();
    expect(result.content[0].text).toContain("已生效");
  });

  it("run_now 把 run id 回给模型", async () => {
    const fake = fakeScheduler(
      changeResult({
        kind: "run_now",
        runId: "run-9",
        summary: "【定时任务 · 立即运行】\n任务：喝水提醒（id task-1）",
      }),
    );
    const result = (await runPiWorkCall(
      call("change_scheduled_task", { kind: "run_now", taskId: "task-1" }),
      fake.scheduler,
      { sessionId: "session-1" },
    )) as unknown as Result;

    expect(fake.applyChange.mock.calls[0]).toEqual(["run_now", { id: "task-1" }, "session-1"]);
    expect(result.details.kind).toBe("run_now");
    expect(result.details.runId).toBe("run-9");
    expect(result.content[0].text).toContain("【定时任务 · 立即运行】");
    expect(result.content[0].text).toContain("已生效");
  });
});

describe("错误码映射成文本", () => {
  it("能力层拒绝时文本形如 Error [code]，details 带同一个 error", async () => {
    const scheduler = {
      applyChange: vi.fn(async () => {
        throw Object.assign(new Error("已存在同名任务"), { code: "name_exists" });
      }),
    } as unknown as SchedulerCapability;

    const result = await runWith(scheduler, call("change_scheduled_task", { kind: "delete", taskId: "task-1" }));

    expect(result.content[0].text).toBe("Error [name_exists]: 已存在同名任务");
    expect(result.details.error).toBe("name_exists");
    expect(result.details.capability).toBe("change_scheduled_task");
  });

  it("任务不存在时把 not_found 原样传给模型", async () => {
    const scheduler = {
      applyChange: vi.fn(async () => {
        throw Object.assign(new Error("Scheduled task not found: ghost"), { code: "not_found" });
      }),
    } as unknown as SchedulerCapability;

    const result = await runWith(scheduler, call("change_scheduled_task", { kind: "run_now", taskId: "ghost" }));

    expect(result.content[0].text).toBe("Error [not_found]: Scheduled task not found: ghost");
    expect(result.details.error).toBe("not_found");
    expect(result.details.runId).toBeNull();
  });
});

describe("catalog 能力", () => {
  it("list_models 分发到能力的模型清单并给出人话文本", async () => {
    const { result, listModels } = await run(call("list_models"));

    expect(listModels).toHaveBeenCalledTimes(1);
    expect(result.details).toMatchObject({ capability: "list_models", count: 1 });
    expect(result.content[0].text).toContain("anthropic/claude");
    expect(result.content[0].text).toContain("(default)");
  });

  it("list_workspaces 分发到能力的工作目录清单", async () => {
    const { result, listWorkspaces } = await run(call("list_workspaces"));

    expect(listWorkspaces).toHaveBeenCalledTimes(1);
    expect(result.details).toMatchObject({ capability: "list_workspaces", count: 1, serverCwd: "/repo" });
    expect(result.content[0].text).toContain("/repo");
  });

  it("list_tools 默认探测进程工作目录，显式 cwd 时用传来的值", async () => {
    const first = await run(call("list_tools"));
    expect(first.listTools).toHaveBeenCalledWith(process.cwd());
    expect(first.result.details).toMatchObject({ capability: "list_tools", cwd: process.cwd(), count: 1 });
    expect(first.result.content[0].text).toContain("read");

    const second = await run(call("list_tools", { cwd: "/repo" }));
    expect(second.listTools).toHaveBeenCalledWith("/repo");
    expect(second.result.details.cwd).toBe("/repo");
  });
});
