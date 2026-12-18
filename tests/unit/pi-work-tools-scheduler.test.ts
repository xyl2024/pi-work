import { describe, expect, it, vi } from "vitest";
import { SchedulerCapabilityError, type SchedulerCapability } from "@/lib/server/scheduler/capability";
import type {
  SchedulerModelCatalog,
  SchedulerToolOption,
  SchedulerWorkspaceCatalog,
} from "@/lib/server/scheduler/options";
import type { ScheduledTask, TaskRun } from "@/lib/server/scheduler/store";
import type { GetScheduledTaskDetails } from "@/lib/server/self-tools/scheduled-task-actions";
import { piWorkToolName, piWorkTools, runPiWorkTool } from "@/lib/server/self-tools/pi-work-tools";
import type { PlatformCapabilityName } from "@/lib/server/self-tools/platform-capabilities";
import type { PiWorkTurn } from "@/lib/server/self-tools/scheduled-task-changes";

const MODEL_CATALOG: SchedulerModelCatalog = {
  available: [{ provider: "anthropic", id: "claude", name: "Claude" }],
  thinkingLevels: { "anthropic:claude": ["off", "high"] },
  defaultModel: { provider: "anthropic", modelId: "claude" },
};

const WORKSPACE_CATALOG: SchedulerWorkspaceCatalog = {
  serverCwd: "/tmp",
  roots: [{ path: "/tmp", defaultTools: "all", isServerCwd: true }],
};

const TOOL_OPTIONS: SchedulerToolOption[] = [{ name: "read", description: "read a file" }];

const task = {
  id: "t1",
  name: "nightly",
  cron: "0 1 * * *",
  cwd: "/tmp",
  prompt: "ping",
  enabled: true,
  provider: null,
  modelId: null,
  thinkingLevel: null,
  toolNames: null,
  sandboxPolicy: { mode: "workspace-write", approval: "ask" },
  maxLifetimeMs: null,
  timezone: "UTC",
  notification: null,
  source: "ui",
  createdAt: 1,
  updatedAt: 2,
  lastRunAt: null,
  nextRunAt: 3,
  lastRunStatus: null,
} satisfies ScheduledTask;

const run = {
  id: "r1",
  taskId: "t1",
  startedAt: 10,
  endedAt: 20,
  status: "success",
  replyText: "all good",
  error: null,
  sessionId: "s1",
  durationMs: 10,
} satisfies TaskRun;

function fakeCapability(overrides: Partial<SchedulerCapability> = {}): SchedulerCapability {
  return {
    listTasks: () => [],
    getTask: () => null,
    listRuns: () => [],
    listModels: async () => ({ catalog: MODEL_CATALOG, error: null }),
    listWorkspaces: async () => WORKSPACE_CATALOG,
    listTools: async () => ({ tools: TOOL_OPTIONS, error: null }),
    applyChange: vi.fn(),
    ...overrides,
  } as unknown as SchedulerCapability;
}

type PiWorkCallParamsInput = { action: "call"; name: PlatformCapabilityName; arguments?: unknown };

function runPiWorkCall(params: PiWorkCallParamsInput, scheduler: SchedulerCapability, turn?: PiWorkTurn) {
  return runPiWorkTool(params.name, params.arguments, { scheduler, ...(turn ? { turn } : {}) });
}

function call(name: PlatformCapabilityName, args: Record<string, unknown> = {}): PiWorkCallParamsInput {
  return { action: "call", name, arguments: args };
}

describe("平台能力工具的定时任务动作", () => {
  it("每个读动作都分派到对应形状的 details", async () => {
    const cap = fakeCapability({
      listTasks: () => [task],
      getTask: () => task,
      listRuns: () => [run],
    });

    expect((await runPiWorkCall(call("list_scheduled_tasks"), cap)).details).toMatchObject({
      capability: "list_scheduled_tasks",
    });
    expect((await runPiWorkCall(call("get_scheduled_task", { taskId: "t1" }), cap)).details).toEqual(
      expect.objectContaining({ capability: "get_scheduled_task", taskId: "t1" }),
    );
    expect((await runPiWorkCall(call("list_task_runs", { taskId: "t1", limit: 3 }), cap)).details).toEqual(
      expect.objectContaining({ capability: "list_task_runs", limit: 3, count: 1 }),
    );
  });

  it("list_models 分派到能力的模型清单，并给出默认模型与推理档位", async () => {
    const listModels = vi.fn(async () => ({ catalog: MODEL_CATALOG, error: null }));
    const result = await runPiWorkCall(call("list_models"), fakeCapability({ listModels }));

    expect(listModels).toHaveBeenCalledTimes(1);
    expect(result.details).toMatchObject({ capability: "list_models", count: 1 });
    expect(result.content[0].text).toContain("anthropic/claude — Claude (default)");
    expect(result.content[0].text).toContain("thinkingLevels: off, high");
  });

  it("list_models 探测失败时把 internal 写进 details", async () => {
    const cap = fakeCapability({ listModels: async () => ({ catalog: MODEL_CATALOG, error: "boom" }) });
    const result = await runPiWorkCall(call("list_models"), cap);

    expect(result.details).toMatchObject({ capability: "list_models", error: "internal" });
    expect(result.content[0].text).toContain("models probe failed: boom");
  });

  it("list_workspaces 分派到能力的工作目录清单", async () => {
    const listWorkspaces = vi.fn(async () => WORKSPACE_CATALOG);
    const result = await runPiWorkCall(call("list_workspaces"), fakeCapability({ listWorkspaces }));

    expect(listWorkspaces).toHaveBeenCalledTimes(1);
    expect(result.details).toMatchObject({ capability: "list_workspaces", serverCwd: "/tmp", count: 1 });
    expect(result.content[0].text).toContain("/tmp (server cwd); default tools: all");
  });

  it("list_tools 没给 cwd 时用进程工作目录，给了就用传入的", async () => {
    const listTools = vi.fn(async () => ({ tools: TOOL_OPTIONS, error: null }));
    const cap = fakeCapability({ listTools });

    const defaults = await runPiWorkCall(call("list_tools"), cap);
    expect(listTools).toHaveBeenCalledWith(process.cwd());
    expect(defaults.details).toMatchObject({ capability: "list_tools", cwd: process.cwd(), count: 1 });
    expect(defaults.content[0].text).toContain("Tools for");
    expect(defaults.content[0].text).toContain("read");

    const explicit = await runPiWorkCall(call("list_tools", { cwd: "/tmp" }), cap);
    expect(listTools).toHaveBeenLastCalledWith("/tmp");
    expect(explicit.details).toMatchObject({ capability: "list_tools", cwd: "/tmp" });
  });

  it("list_tools 探测失败时把 internal 写进 details", async () => {
    const cap = fakeCapability({ listTools: async () => ({ tools: [], error: "no session" }) });
    const result = await runPiWorkCall(call("list_tools", { cwd: "/tmp" }), cap);

    expect(result.details).toMatchObject({ capability: "list_tools", error: "internal" });
    expect(result.content[0].text).toContain("tools probe failed: no session");
  });

  it("能力层的错误码映射成稳定文本与 details.error", async () => {
    const cap = fakeCapability({
      getTask: () => {
        throw new SchedulerCapabilityError("validation", "cron is invalid", "cron");
      },
    });
    const result = await runPiWorkCall(call("get_scheduled_task", { taskId: "t1" }), cap);
    expect((result.details as GetScheduledTaskDetails).error).toBe("validation");
    expect(result.content[0].text).toBe("Error: validation: cron is invalid");
  });

  it("任务不存在时文本里带 not_found 而不是抛异常", async () => {
    const result = await runPiWorkCall(call("get_scheduled_task", { taskId: "gone" }), fakeCapability());
    expect((result.details as GetScheduledTaskDetails).error).toBe("not_found");
    expect(result.content[0].text).toContain("Error: not_found:");
  });

  it("每个能力都有自己的 pi_work_ 工具", () => {
    for (const name of [
      "list_scheduled_tasks",
      "get_scheduled_task",
      "list_task_runs",
      "list_models",
      "list_workspaces",
      "list_tools",
      "change_scheduled_task",
    ] as PlatformCapabilityName[]) {
      const tool = piWorkTools.find((candidate) => candidate.name === piWorkToolName(name));
      expect(tool, name).toBeDefined();
      expect(tool?.exposure, name).toBe("deferred");
    }
  });
});
