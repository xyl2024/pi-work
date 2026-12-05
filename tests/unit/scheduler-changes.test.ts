import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invalidateAllowedRootsCache } from "@/lib/server/file-access";
import { registerChannel } from "@/lib/server/notifications/channel";
import { changeScheduledTask } from "@/lib/server/self-tools/scheduled-task-changes";
import { agentTaskSource, type ChangeResult } from "@/lib/server/scheduler/changes";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { CreateTaskInput } from "@/lib/server/scheduler/store";

let root: string;
let allowedCwd: string;
let outsideCwd: string;
let counter = 0;

function resetSchedulerGlobals(): void {
  const g = globalThis as { __piSchedulerDb?: { close: () => void }; __piSchedulerMigrated?: boolean };
  g.__piSchedulerDb?.close();
  delete g.__piSchedulerDb;
  delete g.__piSchedulerMigrated;
}

function useDatabase(name: string): void {
  resetSchedulerGlobals();
  process.env.PI_WORK_SCHEDULER_DB = join(root, `${name}.db`);
}

interface Harness {
  capability: SchedulerCapability;
  reschedules: () => number;
  launches: () => Array<{ taskId: string; runId: string }>;
}

async function makeCapability(now?: () => number): Promise<Harness> {
  const { createSchedulerCapability } = await import("@/lib/server/scheduler/capability");
  let count = 0;
  const launches: Array<{ taskId: string; runId: string }> = [];
  const capability = createSchedulerCapability({
    ...(now ? { now } : {}),
    reschedule: () => {
      count += 1;
    },
    launchRun: (task, runId) => {
      launches.push({ taskId: task.id, runId });
    },
  });
  return { capability, reschedules: () => count, launches: () => launches };
}

function baseCreate(overrides: Partial<CreateTaskInput> = {}): CreateTaskInput {
  return {
    name: "喝水提醒",
    cron: "0 9 * * *",
    cwd: allowedCwd,
    prompt: "提醒我喝水",
    provider: "anthropic",
    modelId: "claude-sonnet-4",
    ...overrides,
  };
}

function richCreate(overrides: Partial<CreateTaskInput> = {}): CreateTaskInput {
  return baseCreate({
    name: "巡检测试",
    prompt: "跑一遍受影响的测试",
    thinkingLevel: "high",
    toolNames: ["read", "bash"],
    sandboxPolicy: { mode: "full-access", approval: "never" },
    maxLifetimeMs: 600_000,
    timezone: "Asia/Shanghai",
    notification: {
      onSuccess: true,
      onError: true,
      onTimeout: false,
      channels: [{ type: "test-channel", recipientId: "user-1" }],
    },
    ...overrides,
  });
}

async function errorOf(run: () => Promise<unknown>): Promise<{ code: string; message: string; field?: string }> {
  try {
    await run();
  } catch (error) {
    const typed = error as { code?: string; message?: string; field?: string };
    return { code: typed.code ?? "(no code)", message: typed.message ?? "", field: typed.field };
  }
  return { code: "(resolved)", message: "", field: undefined };
}

async function codeOf(run: () => Promise<unknown>): Promise<string> {
  return (await errorOf(run)).code;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "pi-work-scheduler-changes-"));
  allowedCwd = join(root, "space", "pi-cwd-default");
  outsideCwd = join(root, "outside");
  mkdirSync(allowedCwd, { recursive: true });
  mkdirSync(outsideCwd, { recursive: true });
  process.env.PI_WORK_DATA_DIR = join(root, "data");
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");
  process.env.PI_WORK_LOG_FILE = "off";
  registerChannel({ type: "test-channel", validate: (config) => config, send: async () => {} });
});

beforeEach(() => {
  useDatabase(`db-${++counter}`);
  globalThis.__piCreatedSpaceRoots = new Set([allowedCwd]);
  invalidateAllowedRootsCache();
});

afterAll(() => {
  resetSchedulerGlobals();
  delete process.env.PI_WORK_SCHEDULER_DB;
  delete process.env.PI_WORK_DATA_DIR;
  delete process.env.PI_CODING_AGENT_DIR;
  delete process.env.PI_WORK_LOG_FILE;
  globalThis.__piCreatedSpaceRoots = undefined;
  rmSync(root, { recursive: true, force: true });
});

describe("create 一次落库", () => {
  it("返回摘要与任务，库里立刻能查到，调度被重算", async () => {
    const { capability, reschedules } = await makeCapability();
    const result = await capability.applyChange("create", baseCreate(), "session-1");

    expect(result.kind).toBe("create");
    expect(result.task?.name).toBe("喝水提醒");
    expect(result.source).toBe("agent:session-1");
    expect(result.cronText).toBe("每天 09:00");
    expect(result.summary).toContain("【定时任务 · 新建】");
    expect(result.summary).toContain("喝水提醒");
    expect(result.summary).toContain("每天 09:00");
    expect(result.summary).toContain(allowedCwd);
    expect(result.summary).toContain("anthropic/claude-sonnet-4");
    expect(result.summary).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);

    const tasks = capability.listTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0].id).toBe(result.task?.id);
    expect(tasks[0].source).toBe("agent:session-1");
    expect(tasks[0].nextRunAt).toBe(result.nextRunAt);
    expect(reschedules()).toBe(1);
  });

  it("摘要里带【默认】标记，并说明哪些项是按默认值落库的", async () => {
    const { capability } = await makeCapability();
    const result = await capability.applyChange(
      "create",
      { name: "喝水提醒", cron: "0 9 * * *", cwd: allowedCwd, prompt: "提醒我喝水" },
      "s1",
    );

    expect(result.summary).toContain("工具集【默认】：全部工具");
    expect(result.summary).toContain("超时【默认】：2 小时");
    expect(result.summary).toMatch(/权限【默认】：可写当前项目（workspace-write）/);
    expect(result.summary).toContain("无人可问时该次申请直接拒绝");
    expect(result.summary).toContain("模型【默认】");
    expect(result.summary).toContain("时区【默认】：UTC");
    expect(result.summary).toContain("通知【默认】");
    expect(result.summary).toContain("标【默认】的项");

    expect(result.task?.sandboxPolicy).toEqual({ mode: "workspace-write", approval: "ask" });
    expect(result.task?.toolNames).toBeNull();
    expect(result.task?.maxLifetimeMs).toBeNull();
    expect(result.task?.timezone).toBe("UTC");
  });

  it("按新的权限形状预览变更，并接受旧字段名", async () => {
    const { capability } = await makeCapability();
    const result = await capability.applyChange(
      "create",
      {
        name: "喝水提醒",
        cron: "0 9 * * *",
        cwd: allowedCwd,
        prompt: "提醒我喝水",
        permissionMode: "full_access",
      } as unknown as CreateTaskInput,
      "s1",
    );

    expect(result.task?.sandboxPolicy).toEqual({ mode: "full-access", approval: "never" });
    expect(result.summary).toContain("权限：完全访问（full-access）");
  });

  it("指定过的项不带默认标记", async () => {
    const { capability } = await makeCapability();
    const result = await capability.applyChange("create", richCreate(), "s1");

    expect(result.summary).toContain("工具集：read, bash");
    expect(result.summary).not.toContain("工具集【默认】");
    expect(result.summary).toContain("超时：10 分钟");
    expect(result.summary).not.toContain("超时【默认】");
    expect(result.summary).toContain("权限：完全访问（full-access）");
    expect(result.summary).not.toContain("模型【默认】");
    expect(result.summary).toContain("时区：Asia/Shanghai");
    expect(result.summary).not.toContain("时区【默认】");
    expect(result.summary).toContain("test-channel:user-1（成功 是 / 失败 是 / 超时 否）");
  });

  it("enabled=false 时落库就是停用，没有下次运行时间", async () => {
    const { capability } = await makeCapability();
    const result = await capability.applyChange("create", baseCreate({ enabled: false }), "s1");

    expect(result.nextRunAt).toBeNull();
    expect(result.summary).toContain("已停用");

    const task = capability.listTasks()[0];
    expect(task.enabled).toBe(false);
    expect(task.nextRunAt).toBeNull();
  });

  it("来源固定是 agent:<sessionId>", async () => {
    const { capability } = await makeCapability();
    await capability.applyChange("create", baseCreate({ name: "对话建的" }), "session-42");
    capability.createTask(baseCreate({ name: "界面建的" }));

    const sources = Object.fromEntries(capability.listTasks().map((task) => [task.name, task.source]));
    expect(sources["对话建的"]).toBe("agent:session-42");
    expect(sources["界面建的"]).toBe("ui");
    expect(agentTaskSource("session-42")).toBe("agent:session-42");
  });

  it("同名任务被拒绝，回显已有任务的 id 与节奏", async () => {
    const { capability } = await makeCapability();
    const existing = capability.createTask(baseCreate());

    const error = await errorOf(() => capability.applyChange("create", baseCreate(), "s1"));
    expect(error.code).toBe("name_exists");
    expect(error.field).toBe("name");
    expect(error.message).toContain(existing.id);
    expect(error.message).toContain("每天 09:00");
    expect(capability.listTasks()).toHaveLength(1);
  });

  it("provider 与 modelId 必须成对出现", async () => {
    const { capability } = await makeCapability();

    expect(
      await codeOf(() => capability.applyChange("create", baseCreate({ modelId: undefined }), "s1")),
    ).toBe("validation");
    expect(
      await codeOf(() => capability.applyChange("create", baseCreate({ provider: undefined }), "s1")),
    ).toBe("validation");
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("未知 kind 报 validation", async () => {
    const { capability } = await makeCapability();
    expect(await codeOf(() => capability.applyChange("explode" as never, {} as never, "s1"))).toBe("validation");
  });
});

describe("cwd 允许根校验", () => {
  it("允许根之外的 cwd 被拒绝，错误里列出允许的目录", async () => {
    const { capability } = await makeCapability();
    const error = await errorOf(() => capability.applyChange("create", baseCreate({ cwd: outsideCwd }), "s1"));

    expect(error.code).toBe("validation");
    expect(error.field).toBe("cwd");
    expect(error.message).toContain(allowedCwd);
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("update 把 cwd 改到允许根之外被拒绝，任务留在原地", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());

    const error = await errorOf(() => capability.applyChange("update", { id: task.id, cwd: outsideCwd }, "s1"));
    expect(error.code).toBe("validation");
    expect(error.message).toContain(allowedCwd);
    expect(capability.getTask(task.id)?.cwd).toBe(allowedCwd);
  });

  it("update 把 cwd 改到允许根之内直接落库", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    const inner = join(allowedCwd, "sub");
    mkdirSync(inner, { recursive: true });

    const result = await capability.applyChange("update", { id: task.id, cwd: inner }, "s1");

    expect(result.summary).toContain(inner);
    expect(capability.getTask(task.id)?.cwd).toBe(inner);
  });
});

describe("update 一次落库", () => {
  it("只改一项时其余字段保持原值，摘要写清旧值与新值", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    const result = await capability.applyChange("update", { id: task.id, cron: "30 21 * * *" }, "s1");

    expect(result.summary).toContain("【定时任务 · 修改】");
    expect(result.summary).toContain("每天 09:00");
    expect(result.summary).toContain("每天 21:30");
    expect(result.summary).toContain("未列出的字段保持原值");

    const after = capability.getTask(task.id)!;
    expect(after.cron).toBe("30 21 * * *");
    expect(after.nextRunAt).toBe(result.nextRunAt);
    expect(after.prompt).toBe(task.prompt);
    expect(after.provider).toBe(task.provider);
    expect(after.toolNames).toEqual(task.toolNames);
  });

  it("update 现在可以直接改 enabled", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    const result = await capability.applyChange("update", { id: task.id, enabled: false }, "s1");

    expect(result.summary).toContain("状态：启用 → 停用");
    expect(result.nextRunAt).toBeNull();

    const before = capability.getTask(task.id)!;
    expect(before.enabled).toBe(false);
    expect(before.nextRunAt).toBeNull();
    expect(before.cron).toBe(task.cron);
  });

  it("update 成对给模型时摘要与落库都是同一对", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());

    const result = await capability.applyChange("update", { id: task.id, provider: "openai", modelId: "gpt-5" }, "s1");
    expect(result.summary).toContain("openai/gpt-5");

    const after = capability.getTask(task.id)!;
    expect([after.provider, after.modelId]).toEqual(["openai", "gpt-5"]);
  });

  it("update 的 provider 与 modelId 不成对时拒绝，任务不变", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    expect(await codeOf(() => capability.applyChange("update", { id: task.id, modelId: "claude-opus-4" }, "s1"))).toBe(
      "validation",
    );
    expect(await codeOf(() => capability.applyChange("update", { id: task.id, provider: "openai" }, "s1"))).toBe(
      "validation",
    );
    expect(capability.getTask(task.id)).toEqual(task);
  });

  it("显式清空的项落成 null，摘要写的是清空而不是默认", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    const result = await capability.applyChange(
      "update",
      {
        id: task.id,
        provider: null,
        modelId: null,
        thinkingLevel: null,
        toolNames: null,
        maxLifetimeMs: null,
        notification: null,
      },
      "s1",
    );

    expect(result.summary).toMatch(/模型：anthropic\/claude-sonnet-4 → 清空/);
    expect(result.summary).toMatch(/推理档位：high → 清空/);
    expect(result.summary).toMatch(/工具集：read, bash → 清空/);
    expect(result.summary).toMatch(/超时：10 分钟 → 清空/);
    expect(result.summary).toMatch(/通知：[^\n]*→ 清空/);

    const after = capability.getTask(task.id)!;
    expect(after.provider).toBeNull();
    expect(after.modelId).toBeNull();
    expect(after.thinkingLevel).toBeNull();
    expect(after.toolNames).toBeNull();
    expect(after.maxLifetimeMs).toBeNull();
    expect(after.notification).toBeNull();
    expect(after.cron).toBe(task.cron);
    expect(after.cwd).toBe(task.cwd);
    expect(after.prompt).toBe(task.prompt);
  });

  it("目标不存在时报 not_found", async () => {
    const { capability } = await makeCapability();
    expect(await codeOf(() => capability.applyChange("update", { id: "missing", cron: "0 10 * * *" }, "s1"))).toBe(
      "not_found",
    );
  });
});

describe("delete / run_now / set_enabled 一次落库", () => {
  it("delete 把任务与运行记录一起删掉，摘要提示无法恢复", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    capability.runNow(task.id);

    const result = await capability.applyChange("delete", { id: task.id }, "s1");

    expect(result.kind).toBe("delete");
    expect(result.task).toBeNull();
    expect(result.summary).toContain("【定时任务 · 删除】");
    expect(result.summary).toContain(task.name);
    expect(result.summary).toContain("无法恢复");
    expect(capability.listTasks()).toHaveLength(0);
    expect(capability.getTask(task.id)).toBeNull();

    const { listRuns: listRunsInStore } = await import("@/lib/server/scheduler/store");
    expect(listRunsInStore(task.id)).toHaveLength(0);
  });

  it("run_now 开一条运行记录交给执行器，不动下次运行时间", async () => {
    const { capability, launches } = await makeCapability();
    const task = capability.createTask(baseCreate());
    const before = capability.getTask(task.id)!;

    const result = await capability.applyChange("run_now", { id: task.id }, "s1");

    expect(result.kind).toBe("run_now");
    expect(result.runId).toBeTypeOf("string");
    expect(result.summary).toContain("【定时任务 · 立即运行】");
    expect(result.summary).toMatch(/已立刻执行[^\n]*消耗/);

    const runs = capability.listRuns(task.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ id: result.runId, status: "running" });
    expect(launches()).toEqual([{ taskId: task.id, runId: result.runId }]);

    const after = capability.getTask(task.id)!;
    expect(after.nextRunAt).toBe(before.nextRunAt);
    expect(after.enabled).toBe(before.enabled);
  });

  it("set_enabled=false 立刻停用并清空唤醒时间", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());

    const result = await capability.applyChange("set_enabled", { id: task.id, enabled: false }, "s1");

    expect(result.summary).toContain("【定时任务 · 暂停】");
    expect(result.summary).toContain("启用 → 停用");
    expect(result.nextRunAt).toBeNull();

    const after = capability.getTask(task.id)!;
    expect(after.enabled).toBe(false);
    expect(after.nextRunAt).toBeNull();
  });

  it("set_enabled=true 立刻恢复并算出唤醒时间", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate({ enabled: false }));
    expect(task.nextRunAt).toBeNull();

    const result = await capability.applyChange("set_enabled", { id: task.id, enabled: true }, "s1");

    expect(result.summary).toContain("【定时任务 · 恢复】");
    expect(result.summary).toContain("停用 → 启用");
    expect(result.nextRunAt).not.toBeNull();

    const after = capability.getTask(task.id)!;
    expect(after.enabled).toBe(true);
    expect(after.nextRunAt).toBe(result.nextRunAt);
  });

  it("set_enabled 缺 enabled 报 validation，库里不变", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());

    const error = await errorOf(() => capability.applyChange("set_enabled", { id: task.id } as never, "s1"));
    expect(error.code).toBe("validation");
    expect(error.field).toBe("enabled");
    expect(capability.getTask(task.id)?.enabled).toBe(true);
  });

  for (const kind of ["delete", "run_now", "set_enabled"] as const) {
    it(`${kind} 目标不存在时报 not_found`, async () => {
      const { capability, launches } = await makeCapability();
      const payload = kind === "set_enabled" ? { id: "missing", enabled: false } : { id: "missing" };

      expect(await codeOf(() => capability.applyChange(kind, payload as never, "s1"))).toBe("not_found");
      expect(capability.listTasks()).toHaveLength(0);
      expect(launches()).toHaveLength(0);
    });
  }
});

describe("clearFields 规则", () => {
  const emptyResult: ChangeResult = {
    kind: "update",
    task: null,
    runId: null,
    source: "agent:s1",
    summary: "",
    cronText: null,
    nextRunAt: null,
    nextRunText: null,
  };

  function stubScheduler() {
    const applyChange = vi.fn(async () => emptyResult);
    return { scheduler: { applyChange } as unknown as Pick<SchedulerCapability, "applyChange">, applyChange };
  }

  it("clearFields 把要清空的项变成显式 null 交给能力层", async () => {
    const { scheduler, applyChange } = stubScheduler();

    await changeScheduledTask(
      scheduler,
      { kind: "update", taskId: "task-1", clearFields: ["model", "thinkingLevel"] },
      { sessionId: "s1" },
    );

    expect(applyChange.mock.calls[0]).toEqual([
      "update",
      { id: "task-1", provider: null, modelId: null, thinkingLevel: null },
      "s1",
    ]);
  });

  it("同一项既要设置又要清空时报 validation，不碰能力层", async () => {
    const { scheduler, applyChange } = stubScheduler();

    const result = await changeScheduledTask(
      scheduler,
      { kind: "update", taskId: "task-1", toolNames: ["read"], clearFields: ["toolNames"] },
      { sessionId: "s1" },
    );

    expect(applyChange).not.toHaveBeenCalled();
    expect(result.content[0].text).toContain("Error [validation]");
    expect(result.details.error).toBe("validation");
  });

  it("clearFields 只对 update 生效，别的 kind 报 validation", async () => {
    const { scheduler, applyChange } = stubScheduler();

    const result = await changeScheduledTask(
      scheduler,
      { kind: "delete", taskId: "task-1", clearFields: ["toolNames"] },
      { sessionId: "s1" },
    );

    expect(applyChange).not.toHaveBeenCalled();
    expect(result.details.error).toBe("validation");
  });

  it("未知的 clearFields 项报 validation", async () => {
    const { scheduler, applyChange } = stubScheduler();

    const result = await changeScheduledTask(
      scheduler,
      { kind: "update", taskId: "task-1", clearFields: ["cron"] as never },
      { sessionId: "s1" },
    );

    expect(applyChange).not.toHaveBeenCalled();
    expect(result.details.error).toBe("validation");
  });
});
