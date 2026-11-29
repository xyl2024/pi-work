import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { ScheduledTask } from "@/lib/server/scheduler/store";

let dir: string;
let workspace: string;
let counter = 0;
let mod: typeof import("@/lib/server/scheduler/capability");

const reschedule = vi.fn();
const launchRun = vi.fn();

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
  return mod.createSchedulerCapability({ reschedule, launchRun });
}

function capabilityWithOptions(): Promise<SchedulerCapability> {
  return Promise.resolve(
    mod.createSchedulerCapability({
      reschedule,
      launchRun,
      options: {
        readModels: async () => ({ available: [], thinkingLevels: {}, defaultModel: null }),
        readCwdToolSelection: () => ["read"],
        readAllowedRoots: async () => new Set([workspace]),
        serverTimezone: () => "UTC",
        listTools: async () => [{ name: "read", description: "read" }],
      },
    }),
  );
}

const baseInput = () => ({
  name: "morning report",
  cron: "0 9 * * *",
  cwd: workspace,
  prompt: "summarize the repo",
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-scheduler-capability-"));
  workspace = join(dir, "workspace");
  mkdirSync(workspace, { recursive: true });
  process.env.PI_WORK_LOG_FILE = "off";
  mod = await import("@/lib/server/scheduler/capability");
});

beforeEach(() => {
  useDatabase(`db-${++counter}`);
  reschedule.mockReset();
  launchRun.mockReset();
});

afterAll(() => {
  resetSchedulerGlobals();
  delete process.env.PI_WORK_SCHEDULER_DB;
  delete process.env.PI_WORK_LOG_FILE;
  rmSync(dir, { recursive: true, force: true });
});

describe("createTask", () => {
  it("拒绝非法 cron 并报出错误码与字段，不落库也不重排", () => {
    const cap = capability();
    expect(() => cap.createTask({ ...baseInput(), cron: "not a cron" })).toThrowError(
      expect.objectContaining({ code: "validation", field: "cron" }),
    );
    expect(cap.listTasks()).toEqual([]);
    expect(reschedule).not.toHaveBeenCalled();
  });

  it("创建成功后返回任务并重排唤醒时间", () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    expect(task.name).toBe("morning report");
    expect(task.enabled).toBe(true);
    expect(task.nextRunAt).toBeTypeOf("number");
    expect(cap.listTasks().map((t) => t.id)).toEqual([task.id]);
    expect(reschedule).toHaveBeenCalledTimes(1);
  });
});

describe("updateTask", () => {
  it("缺少 id 时报 validation，且不落到 not_found", () => {
    const cap = capability();
    expect(() => cap.updateTask({ name: "x" } as never)).toThrowError(
      expect.objectContaining({ code: "validation", message: "id is required" }),
    );
    expect(reschedule).not.toHaveBeenCalled();
  });

  it("任务不存在时报 not_found", () => {
    const cap = capability();
    expect(() => cap.updateTask({ id: "missing", name: "x" })).toThrowError(
      expect.objectContaining({ code: "not_found" }),
    );
    expect(reschedule).not.toHaveBeenCalled();
  });

  it("部分字段更新只改指定项并重排", () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    reschedule.mockReset();
    const updated = cap.updateTask({ id: task.id, cron: "0 10 * * *" });
    expect(updated.cron).toBe("0 10 * * *");
    expect(updated.prompt).toBe("summarize the repo");
    expect(reschedule).toHaveBeenCalledTimes(1);
  });
});

describe("setEnabled", () => {
  it("暂停后库里标记为停用并清空下次运行时间", () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    reschedule.mockReset();
    const paused = cap.setEnabled(task.id, false);
    expect(paused.enabled).toBe(false);
    expect(paused.nextRunAt).toBeNull();
    expect(cap.getTask(task.id)?.enabled).toBe(false);
    expect(reschedule).toHaveBeenCalledTimes(1);
  });
});

describe("deleteTask", () => {
  it("删除任务连同运行历史一起消失", () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    cap.runNow(task.id);
    expect(cap.listRuns(task.id)).toHaveLength(1);
    reschedule.mockReset();
    cap.deleteTask(task.id);
    expect(cap.getTask(task.id)).toBeNull();
    expect(() => cap.listRuns(task.id)).toThrowError(expect.objectContaining({ code: "not_found" }));
    expect(reschedule).toHaveBeenCalledTimes(1);
  });

  it("删除不存在的任务报 not_found", () => {
    const cap = capability();
    expect(() => cap.deleteTask("missing")).toThrowError(expect.objectContaining({ code: "not_found" }));
    expect(reschedule).not.toHaveBeenCalled();
  });
});

describe("runNow", () => {
  it("开一条运行记录并交给执行器，不推进下次运行时间", () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    const before = cap.getTask(task.id)!.nextRunAt;
    reschedule.mockReset();
    const { runId } = cap.runNow(task.id);
    expect(runId).toBeTypeOf("string");
    const runs = cap.listRuns(task.id);
    expect(runs[0]).toMatchObject({ id: runId, status: "running" });
    expect(launchRun).toHaveBeenCalledTimes(1);
    expect((launchRun.mock.calls[0][0] as ScheduledTask).id).toBe(task.id);
    expect(cap.getTask(task.id)!.nextRunAt).toBe(before);
    expect(reschedule).not.toHaveBeenCalled();
  });

  it("任务不存在时报 not_found，不启动执行", () => {
    const cap = capability();
    expect(() => cap.runNow("missing")).toThrowError(expect.objectContaining({ code: "not_found" }));
    expect(launchRun).not.toHaveBeenCalled();
  });
});

describe("listRuns", () => {
  it("任务不存在时报 not_found", () => {
    const cap = capability();
    expect(() => cap.listRuns("missing", 10)).toThrowError(expect.objectContaining({ code: "not_found" }));
  });

  it("按 limit 截断", () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    cap.runNow(task.id);
    cap.runNow(task.id);
    cap.runNow(task.id);
    expect(cap.listRuns(task.id)).toHaveLength(3);
    expect(cap.listRuns(task.id, 2)).toHaveLength(2);
  });
});

describe("getOptions", () => {
  it("把 withTools 与注入的依赖透给选项面", async () => {
    const cap = await capabilityWithOptions();
    const withoutTools = await cap.getOptions({ cwd: workspace });
    expect(withoutTools.tools).toBeNull();
    expect(withoutTools.cwd).toEqual({ path: workspace, toolSelection: ["read"] });
    expect(withoutTools.allowedRoots).toEqual([workspace]);

    const withTools = await cap.getOptions({ cwd: workspace, withTools: true });
    expect(withTools.tools).toEqual([{ name: "read", description: "read" }]);
  });
});

describe("adoptClientTimezone", () => {
  it("没有遗留任务时什么都不改，也不重排", () => {
    const cap = capability();
    cap.createTask(baseInput());
    reschedule.mockReset();
    expect(cap.adoptClientTimezone("Asia/Shanghai")).toBe(false);
    expect(reschedule).not.toHaveBeenCalled();
    expect(cap.listTasks()).toHaveLength(1);
  });
});
