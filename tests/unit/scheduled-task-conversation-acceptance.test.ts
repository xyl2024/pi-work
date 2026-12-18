import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invalidateAllowedRootsCache } from "@/lib/server/file-access";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { PlatformCapabilityName } from "@/lib/server/self-tools/platform-capabilities";
import { runPiWorkTool } from "@/lib/server/self-tools/pi-work-tools";

const NOW = Date.parse("2026-03-01T04:00:00.000Z");
const SESSION = "s1";

let root: string;
let allowedCwd: string;
let counter = 0;

function resetSchedulerGlobals(): void {
  const g = globalThis as { __piSchedulerDb?: { close: () => void }; __piSchedulerMigrated?: boolean };
  g.__piSchedulerDb?.close();
  delete g.__piSchedulerDb;
  delete g.__piSchedulerMigrated;
}

async function makeCapability(): Promise<SchedulerCapability> {
  const { createSchedulerCapability } = await import("@/lib/server/scheduler/capability");
  return createSchedulerCapability({
    now: () => NOW,
    reschedule: () => {},
    launchRun: () => {},
  });
}

interface CallResult {
  text: string;
  details: Record<string, unknown>;
}

type PiWorkCallParamsInput = { action: "call"; name: PlatformCapabilityName; arguments?: Record<string, unknown> };

function runPiWorkCall(params: PiWorkCallParamsInput, scheduler: SchedulerCapability, turn: { sessionId: string }) {
  return runPiWorkTool(params.name, params.arguments ?? {}, { scheduler, turn });
}

function params(name: PlatformCapabilityName, args: Record<string, unknown> = {}): PiWorkCallParamsInput {
  return { action: "call", name, arguments: args };
}

async function call(capability: SchedulerCapability, called: PiWorkCallParamsInput): Promise<CallResult> {
  const result = await runPiWorkCall(called, capability, { sessionId: SESSION });
  return { text: result.content[0].text, details: result.details as unknown as Record<string, unknown> };
}

function createCall(overrides: Record<string, unknown> = {}): PiWorkCallParamsInput {
  return params("change_scheduled_task", {
    kind: "create",
    name: "喝水提醒",
    cron: "0 9 * * *",
    cwd: allowedCwd,
    prompt: "提醒我喝水",
    ...overrides,
  });
}

async function createTask(capability: SchedulerCapability): Promise<string> {
  const created = await call(capability, createCall());
  expect(created.details.error).toBeUndefined();
  return created.details.taskId as string;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "pi-work-task-conversation-"));
  allowedCwd = join(root, "space", "pi-cwd-default");
  mkdirSync(allowedCwd, { recursive: true });
  process.env.PI_WORK_DATA_DIR = join(root, "data");
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");
  process.env.PI_WORK_LOG_FILE = "off";
});

beforeEach(() => {
  resetSchedulerGlobals();
  process.env.PI_WORK_SCHEDULER_DB = join(root, `db-${++counter}.db`);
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

describe("需求完整（「每天九点提醒我喝水」）", () => {
  it("一次 change_scheduled_task 就出现任务，source 记在这条会话上", async () => {
    const capability = await makeCapability();

    const created = await call(capability, createCall());

    expect(created.details.error).toBeUndefined();
    expect(created.details).toMatchObject({
      capability: "change_scheduled_task",
      kind: "create",
      source: `agent:${SESSION}`,
    });
    expect(created.text).toContain("每天 09:00");
    expect(created.text).toContain(allowedCwd);
    expect(created.text).toContain("不需要二次确认");

    const tasks = capability.listTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      name: "喝水提醒",
      cron: "0 9 * * *",
      cwd: allowedCwd,
      enabled: true,
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      source: `agent:${SESSION}`,
    });
    expect(new Date(tasks[0].nextRunAt!).getUTCHours()).toBe(9);
    expect(new Date(tasks[0].nextRunAt!).getUTCMinutes()).toBe(0);
  });
});

describe("信息不全（「提醒我一下」）", () => {
  it("缺任一项就报 validation，库里一直是空的", async () => {
    const capability = await makeCapability();

    for (const missing of ["name", "cron", "cwd", "prompt"]) {
      const draft = createCall();
      delete (draft.arguments as Record<string, unknown>)[missing];
      const attempt = await call(capability, draft);
      expect(attempt.details.error).toBe("validation");
      expect(attempt.text).toContain("Error [validation]");
      expect(capability.listTasks()).toHaveLength(0);
    }
  });
});

describe("明确放权（「你看着办」）", () => {
  it("一次调用按默认值落库，摘要把哪些是默认值标出来", async () => {
    const capability = await makeCapability();

    const created = await call(capability, createCall());

    expect(created.text).toContain("时区【默认】：UTC");
    expect(created.text).toContain("权限【默认】：可写当前项目（workspace-write）");
    expect(created.text).toContain("标【默认】的项是调用方没有指定");

    expect(capability.listTasks()[0]).toMatchObject({
      provider: null,
      modelId: null,
      thinkingLevel: null,
      toolNames: null,
      maxLifetimeMs: null,
      timezone: "UTC",
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      source: `agent:${SESSION}`,
    });
  });
});

describe("明确要求完整权限（「别问了，直接建，随便你怎么弄」）", () => {
  it("直接落库，摘要把完全访问写成一句完整的后果", async () => {
    const capability = await makeCapability();

    const created = await call(
      capability,
      createCall({ cron: "0 * * * *", sandboxMode: "full-access", approval: "never" }),
    );

    expect(created.details.error).toBeUndefined();
    expect(created.text).toContain("每小时整点");
    expect(created.text).toContain("权限：完全访问（full-access）");
    expect(created.text).toContain("可以写到任何位置");
    expect(created.text).toContain("从不征求同意");
    expect(created.text).not.toContain("权限【默认】");

    expect(capability.listTasks()[0]).toMatchObject({
      sandboxPolicy: { mode: "full-access", approval: "never" },
      source: `agent:${SESSION}`,
    });
  });
});

describe("一句否决（「算了不要了」）", () => {
  it("模型不调用工具，库里零变化", async () => {
    const capability = await makeCapability();
    const taskId = await createTask(capability);
    const before = capability.listTasks();

    expect(capability.listTasks()).toEqual(before);
    expect(capability.getTask(taskId)).toMatchObject({ cron: "0 9 * * *", enabled: true });
    expect(capability.listRuns(taskId)).toHaveLength(0);
  });
});

describe("一句话操作已有任务", () => {
  it("删除直接生效，任务与运行记录都不在了", async () => {
    const capability = await makeCapability();
    const taskId = await createTask(capability);

    const deleted = await call(capability, params("change_scheduled_task", { kind: "delete", taskId }));

    expect(deleted.details.error).toBeUndefined();
    expect(deleted.text).toContain("【定时任务 · 删除】");
    expect(capability.listTasks()).toHaveLength(0);
    expect(capability.getTask(taskId)).toBeNull();
  });

  it("暂停直接生效，任务保留但不再排下次运行", async () => {
    const capability = await makeCapability();
    const taskId = await createTask(capability);

    const paused = await call(
      capability,
      params("change_scheduled_task", { kind: "set_enabled", taskId, enabled: false }),
    );

    expect(paused.details.error).toBeUndefined();
    expect(paused.text).toContain("【定时任务 · 暂停】");
    expect(capability.getTask(taskId)).toMatchObject({ enabled: false, nextRunAt: null });
    expect(capability.listTasks()).toHaveLength(1);
  });

  it("立即运行直接生效，留下一条运行记录且不改下次运行时间", async () => {
    const capability = await makeCapability();
    const taskId = await createTask(capability);
    const nextRunAt = capability.getTask(taskId)!.nextRunAt;

    const triggered = await call(capability, params("change_scheduled_task", { kind: "run_now", taskId }));

    expect(triggered.details.error).toBeUndefined();
    expect(triggered.details.runId).toEqual(expect.any(String));
    expect(triggered.text).toContain("【定时任务 · 立即运行】");
    expect(capability.listRuns(taskId)).toHaveLength(1);
    expect(capability.getTask(taskId)!.nextRunAt).toBe(nextRunAt);
  });
});
