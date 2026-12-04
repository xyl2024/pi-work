import { describe, expect, it, vi } from "vitest";
import { SchedulerCapabilityError, type SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { SchedulerOptions } from "@/lib/server/scheduler/options";
import type { ScheduledTask, TaskRun } from "@/lib/server/scheduler/store";
import type { GetScheduledTaskDetails } from "@/lib/server/self-tools/scheduled-task-actions";
import {
  piWorkCallTool,
  runPiWorkCall,
  type PiWorkCallParamsInput,
} from "@/lib/server/self-tools/pi-work-call";
import type { PlatformCapabilityName } from "@/lib/server/self-tools/platform-capabilities";

const options: SchedulerOptions = {
  models: { available: [], thinkingLevels: {}, defaultModel: null },
  permissionModes: { values: ["full_access", "auto_deny"], default: "auto_deny" },
  timezones: { common: ["UTC"], server: "UTC" },
  notifications: { channels: [] },
  cwd: null,
  allowedRoots: [],
  tools: null,
  errors: { models: null, tools: null },
};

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
  permissionMode: "auto_deny",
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
    getOptions: async () => options,
    createTask: vi.fn(),
    updateTask: vi.fn(),
    deleteTask: vi.fn(),
    runNow: vi.fn(),
    setEnabled: vi.fn(),
    adoptClientTimezone: vi.fn(),
    ...overrides,
  } as unknown as SchedulerCapability;
}

function call(name: PlatformCapabilityName, args: Record<string, unknown> = {}): PiWorkCallParamsInput {
  return { action: "call", name, arguments: args };
}

describe("runPiWorkCall 的定时任务动作", () => {
  it("每个新动作都分派到对应形状的 details", async () => {
    const cap = fakeCapability({
      listTasks: () => [task],
      getTask: () => task,
      listRuns: () => [run],
    });

    expect((await runPiWorkCall(call("list_scheduled_tasks"), cap)).details).toMatchObject({ capability: "list_scheduled_tasks" });
    expect((await runPiWorkCall(call("get_scheduled_task", { taskId: "t1" }), cap)).details).toEqual(
      expect.objectContaining({ capability: "get_scheduled_task", taskId: "t1" }),
    );
    expect((await runPiWorkCall(call("list_task_runs", { taskId: "t1", limit: 3 }), cap)).details).toEqual(
      expect.objectContaining({ capability: "list_task_runs", limit: 3, count: 1 }),
    );
    expect((await runPiWorkCall(call("get_scheduled_task_options", { cwd: "/tmp" }), cap)).details).toEqual(
      expect.objectContaining({ capability: "get_scheduled_task_options", cwd: "/tmp", withTools: false }),
    );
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

  it("没有指定 cwd 时用进程工作目录，withTools 只在显式要求时为真", async () => {
    const getOptions = vi.fn(async () => options);
    const cap = fakeCapability({ getOptions });
    await runPiWorkCall(call("get_scheduled_task_options"), cap);
    expect(getOptions).toHaveBeenCalledWith({ cwd: process.cwd(), withTools: false });
    await runPiWorkCall(call("get_scheduled_task_options", { cwd: "/tmp", withTools: true }), cap);
    expect(getOptions).toHaveBeenLastCalledWith({ cwd: "/tmp", withTools: true });
  });

  it("工具描述与 prompt snippet 覆盖平台能力面", () => {
    for (const action of ["list_scheduled_tasks", "get_scheduled_task", "list_task_runs", "get_scheduled_task_options"]) {
      expect(piWorkCallTool.description).toContain(action);
    }
    expect(piWorkCallTool.promptSnippet).toContain("search");
    expect(piWorkCallTool.promptSnippet).toContain("call");
  });
});
