import { describe, expect, it, vi } from "vitest";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { ScheduledTask } from "@/lib/server/scheduler/store";
import { runPiWorkCall } from "@/lib/server/self-tools/pi-work-call";
import type { GetScheduledTaskDetails } from "@/lib/server/self-tools/scheduled-task-actions";
import type { PiWorkCallErrorDetails } from "@/lib/server/self-tools/platform-capabilities";

function fakeScheduler(overrides: Partial<SchedulerCapability> = {}): SchedulerCapability {
  return {
    listTasks: () => [],
    getTask: () => null,
    listRuns: () => [],
    listModels: async () => ({ catalog: { available: [], thinkingLevels: {}, defaultModel: null }, error: null }),
    listWorkspaces: async () => ({ serverCwd: "/tmp", roots: [] }),
    listTools: async () => ({ tools: [], error: null }),
    createTask: vi.fn(),
    updateTask: vi.fn(),
    deleteTask: vi.fn(),
    runNow: vi.fn(),
    setEnabled: vi.fn(),
    adoptClientTimezone: vi.fn(),
    ...overrides,
  } as unknown as SchedulerCapability;
}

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

describe("pi_work_call 的 call 动作", () => {
  it("用能力名加参数对象执行能力，结果正文与 details 都是该能力自己的", async () => {
    const scheduler = fakeScheduler({ listTasks: () => [task] });

    const result = await runPiWorkCall({ action: "call", name: "list_scheduled_tasks", arguments: {} }, scheduler);

    expect(result.details).toMatchObject({ capability: "list_scheduled_tasks", count: 1 });
    expect(result.content[0].text).toContain("nightly");
    expect(result.isError).toBeUndefined();
  });

  it("不带 arguments 时按空参数执行不需要参数的能力", async () => {
    const result = await runPiWorkCall({ action: "call", name: "list_scheduled_tasks" }, fakeScheduler());

    expect(result.details).toMatchObject({ capability: "list_scheduled_tasks" });
    expect(result.isError).toBeUndefined();
  });

  it("名字不认识时报 unknown_capability，附三个最接近的候选名并提示用 search", async () => {
    const result = await runPiWorkCall({ action: "call", name: "list_scheduled_task" }, fakeScheduler());
    const details = result.details as PiWorkCallErrorDetails;
    const text = result.content[0].text;

    expect(result.isError).toBe(true);
    expect(details).toMatchObject({ capability: "list_scheduled_task", error: "unknown_capability" });
    expect(details.candidates).toHaveLength(3);
    expect(details.candidates?.[0]).toBe("list_scheduled_tasks");
    expect(text).toContain("unknown_capability");
    expect(text).toContain("search");
    for (const candidate of details.candidates ?? []) expect(text).toContain(candidate);
  });

  it("空名字按未知能力处理", async () => {
    const result = await runPiWorkCall({ action: "call", name: "" }, fakeScheduler());

    expect(result.isError).toBe(true);
    expect((result.details as PiWorkCallErrorDetails).error).toBe("unknown_capability");
    expect((result.details as PiWorkCallErrorDetails).candidates).toHaveLength(3);
  });

  it("缺必填字段时报 invalid_arguments，正文给出失败路径与完整 schema", async () => {
    const result = await runPiWorkCall(
      {
        action: "call",
        name: "change_scheduled_task",
        arguments: { kind: "create", notification: { channels: [{ type: "wechat" }] } },
      },
      fakeScheduler(),
    );
    const details = result.details as PiWorkCallErrorDetails;
    const text = result.content[0].text;

    expect(result.isError).toBe(true);
    expect(details).toMatchObject({ capability: "change_scheduled_task", error: "invalid_arguments" });
    expect(details.failurePaths).toContain("arguments.notification.channels.0.recipientId");
    expect(text).toContain("invalid_arguments");
    expect(text).toContain("arguments.notification.channels.0.recipientId");
    expect(text).toContain("must have required properties recipientId");
    expect(text).toContain('"clearFields"');
    expect(text).toContain('"additionalProperties": false');
  });

  it("多传能力不接受的字段时报 invalid_arguments 并点名多出来的字段", async () => {
    const result = await runPiWorkCall(
      { action: "call", name: "list_scheduled_tasks", arguments: { limit: 3 } },
      fakeScheduler(),
    );
    const details = result.details as PiWorkCallErrorDetails;
    const text = result.content[0].text;

    expect(result.isError).toBe(true);
    expect(details).toMatchObject({ capability: "list_scheduled_tasks", error: "invalid_arguments" });
    expect(details.unknownFields).toEqual(["limit"]);
    expect(details.failurePaths).toContain("arguments.limit");
    expect(text).toContain("arguments.limit");
    expect(text).toContain("invalid_arguments");
  });

  it("参数类型不符时报 invalid_arguments 并给出失败路径", async () => {
    const result = await runPiWorkCall(
      { action: "call", name: "list_recent_sessions", arguments: { limit: "many" } },
      fakeScheduler(),
    );
    const details = result.details as PiWorkCallErrorDetails;

    expect(result.isError).toBe(true);
    expect(details.error).toBe("invalid_arguments");
    expect(details.failurePaths).toEqual(["arguments.limit"]);
    expect(result.content[0].text).toContain("must be integer");
  });

  it("参数不是对象时按调用形状错误处理", async () => {
    const result = await runPiWorkCall(
      { action: "call", name: "list_scheduled_tasks", arguments: "none" },
      fakeScheduler(),
    );

    expect(result.isError).toBe(true);
    expect((result.details as PiWorkCallErrorDetails).error).toBe("invalid_arguments");
    expect((result.details as PiWorkCallErrorDetails).failurePaths).toEqual(["arguments"]);
  });

  it("能力自身的业务错误不置调用形状错误标记", async () => {
    const result = await runPiWorkCall(
      { action: "call", name: "get_scheduled_task", arguments: { taskId: "ghost" } },
      fakeScheduler(),
    );

    expect((result.details as GetScheduledTaskDetails).error).toBe("not_found");
    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toContain("Error: not_found:");
  });

  it("call 的参数对象原样交给能力，不被任何适配层改写", async () => {
    const getTask = vi.fn(() => null);
    await runPiWorkCall(
      { action: "call", name: "get_scheduled_task", arguments: { taskId: "ghost" } },
      fakeScheduler({ getTask }),
    );

    expect(getTask).toHaveBeenCalledWith("ghost");
  });
});
