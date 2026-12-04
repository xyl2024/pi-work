import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerChannel } from "@/lib/server/notifications/channel";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import { MAX_TEXT } from "@/lib/server/self-tools/text";
import type * as ActionsModule from "@/lib/server/self-tools/scheduled-task-actions";

let dir: string;
let workspace: string;
let counter = 0;
let mod: typeof import("@/lib/server/scheduler/capability");
let actions: typeof ActionsModule;

function resetSchedulerGlobals(): void {
  const g = globalThis as { __piSchedulerDb?: { close: () => void }; __piSchedulerMigrated?: boolean };
  g.__piSchedulerDb?.close();
  delete g.__piSchedulerDb;
  delete g.__piSchedulerMigrated;
}

function useDatabase(name: string): void {
  resetSchedulerGlobals();
  process.env.PI_WORK_SCHEDULER_DB = join(dir, `${name}.db`);
}

function capability(): SchedulerCapability {
  return mod.createSchedulerCapability({
    reschedule: () => {},
    launchRun: () => {},
    options: {
      readModels: async () => ({
        available: [{ provider: "anthropic", id: "claude", name: "Claude" }],
        thinkingLevels: { "anthropic:claude": ["off", "high"] },
        defaultModel: { provider: "anthropic", modelId: "claude" },
      }),
      readCwdToolSelection: () => ["read", "bash"],
      readAllowedRoots: async () => new Set([workspace]),
      listNotificationChannels: () => ["wechat"],
      serverTimezone: () => "UTC",
      listTools: async () => [{ name: "read", description: "read a file" }],
    },
  });
}

const baseInput = () => ({
  name: "morning report",
  cron: "0 9 * * *",
  cwd: workspace,
  prompt: "summarize the repo",
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-scheduled-task-actions-"));
  workspace = join(dir, "workspace");
  mkdirSync(workspace, { recursive: true });
  process.env.PI_WORK_LOG_FILE = "off";
  registerChannel({ type: "test-channel", validate: (config) => config, send: async () => {} });
  mod = await import("@/lib/server/scheduler/capability");
  actions = await import("@/lib/server/self-tools/scheduled-task-actions");
});

beforeEach(() => {
  useDatabase(`db-${++counter}`);
});

afterAll(() => {
  resetSchedulerGlobals();
  delete process.env.PI_WORK_SCHEDULER_DB;
  delete process.env.PI_WORK_LOG_FILE;
  rmSync(dir, { recursive: true, force: true });
});

describe("list_scheduled_tasks", () => {
  it("一个任务都没有时返回一句明确的没有任务", async () => {
    const result = await actions.listScheduledTasks(capability());
    expect(result.details).toEqual({ capability: "list_scheduled_tasks", tasks: [], count: 0 });
    expect(result.content[0].text).toContain("No scheduled tasks");
  });

  it("每条带名字、cron 的人话描述、启用状态、下次与上次运行时间", async () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    const result = await actions.listScheduledTasks(cap);
    expect(result.details.count).toBe(1);
    expect(result.details.tasks[0]).toMatchObject({
      id: task.id,
      name: "morning report",
      cron: "0 9 * * *",
      scheduleText: "daily at 09:00",
      enabled: true,
      lastRunAt: null,
    });
    expect(result.details.tasks[0].nextRunAt).toBeTypeOf("number");
    expect(result.content[0].text).toContain("morning report");
    expect(result.content[0].text).toContain("daily at 09:00");
  });
});

describe("get_scheduled_task", () => {
  it("返回单个任务的全部配置", async () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    const result = await actions.getScheduledTask(cap, task.id);
    expect(result.details.task).toMatchObject({
      id: task.id,
      name: "morning report",
      cron: "0 9 * * *",
      scheduleText: "daily at 09:00",
      cwd: workspace,
      prompt: "summarize the repo",
      enabled: true,
      permissionMode: "auto_deny",
      timezone: "UTC",
    });
    expect(result.content[0].text).toContain(`id: ${task.id}`);
  });

  it("任务不存在时返回稳定错误码而不是抛异常", async () => {
    const result = await actions.getScheduledTask(capability(), "missing");
    expect(result.details.task).toBeNull();
    expect(result.details.error).toBe("not_found");
    expect(result.content[0].text).toContain("not_found");
  });

  it("详情文本里能读到通知目标与触发条件", async () => {
    const cap = capability();
    const task = cap.createTask({
      ...baseInput(),
      notification: {
        onSuccess: true,
        onError: false,
        onTimeout: false,
        channels: [{ type: "test-channel", recipientId: "user-1" }],
      },
    });
    const result = await actions.getScheduledTask(cap, task.id);
    expect(result.details.task?.notification?.channels[0]).toMatchObject({ type: "test-channel", recipientId: "user-1" });
    expect(result.content[0].text).toContain("test-channel:user-1 (success=true error=false timeout=false)");
  });

  it("超长 prompt 走截断语义", async () => {
    const cap = capability();
    const task = cap.createTask({ ...baseInput(), prompt: "x".repeat(20_000) });
    const result = await actions.getScheduledTask(cap, task.id);
    expect(result.content[0].text.length).toBeLessThanOrEqual(MAX_TEXT + 60);
    expect(result.content[0].text).toContain("truncated");
  });
});

describe("list_task_runs", () => {
  it("每次运行带状态、开始时间、耗时、输出摘要与会话标识", async () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    const { runId } = cap.runNow(task.id);
    const result = await actions.listTaskRuns(cap, task.id);
    expect(result.details.runs[0]).toMatchObject({ id: runId, status: "running", sessionId: null });
    expect(result.details.runs[0].startedAt).toBeTypeOf("number");
    expect(result.content[0].text).toContain(runId);
  });

  it("按 limit 截断运行历史", async () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    cap.runNow(task.id);
    cap.runNow(task.id);
    cap.runNow(task.id);
    expect((await actions.listTaskRuns(cap, task.id, 2)).details.runs).toHaveLength(2);
    expect((await actions.listTaskRuns(cap, task.id)).details.runs).toHaveLength(3);
  });

  it("任务不存在时返回 not_found", async () => {
    const result = await actions.listTaskRuns(capability(), "missing");
    expect(result.details.error).toBe("not_found");
    expect(result.content[0].text).toContain("not_found");
  });

  it("很长的输出摘要不会撑爆返回文本", async () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    const { runId } = cap.runNow(task.id);
    const store = await import("@/lib/server/scheduler/store");
    store.recordRunEnd(runId, { status: "success", replyText: "y".repeat(10_000), durationMs: 12 });
    const result = await actions.listTaskRuns(cap, task.id);
    expect(result.content[0].text.length).toBeLessThanOrEqual(MAX_TEXT + 60);
    expect(result.content[0].text).toContain("truncated");
  });
});

describe("get_scheduled_task_options", () => {
  it("默认不含工具清单，显式要求时才现拉", async () => {
    const cap = capability();
    const withoutTools = await actions.getScheduledTaskOptions(cap, { cwd: workspace });
    expect(withoutTools.details.options?.tools).toBeNull();
    expect(withoutTools.details.options?.cwd).toEqual({ path: workspace, toolSelection: ["read", "bash"] });

    const withTools = await actions.getScheduledTaskOptions(cap, { cwd: workspace, withTools: true });
    expect(withTools.details.options?.tools).toEqual([{ name: "read", description: "read a file" }]);
  });

  it("文本里能读到模型、权限档位、时区与允许的工作目录", async () => {
    const result = await actions.getScheduledTaskOptions(capability(), { cwd: workspace });
    expect(result.content[0].text).toContain("anthropic/claude");
    expect(result.content[0].text).toContain("auto_deny");
    expect(result.content[0].text).toContain("UTC");
    expect(result.content[0].text).toContain(workspace);
  });

  it("文本里能读到可用的通知渠道", async () => {
    const result = await actions.getScheduledTaskOptions(capability(), { cwd: workspace });
    expect(result.details.options?.notifications.channels).toEqual(["wechat"]);
    expect(result.content[0].text).toContain("notificationChannels: wechat");
  });
});
