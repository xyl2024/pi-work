import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invalidateAllowedRootsCache } from "@/lib/server/file-access";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { SchedulerCatalogDeps } from "@/lib/server/scheduler/options";
import type { ScheduledTask } from "@/lib/server/scheduler/store";
import type { ToolSelection } from "@/lib/shared/types";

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

function capabilityWithCatalog(catalog: SchedulerCatalogDeps): SchedulerCapability {
  return mod.createSchedulerCapability({ reschedule, launchRun, catalog });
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
  process.env.PI_WORK_DATA_DIR = join(dir, "data");
  process.env.PI_CODING_AGENT_DIR = join(dir, "agent");
  process.env.PI_WORK_LOG_FILE = "off";
  mod = await import("@/lib/server/scheduler/capability");
});

beforeEach(() => {
  useDatabase(`db-${++counter}`);
  globalThis.__piCreatedSpaceRoots = new Set([workspace]);
  invalidateAllowedRootsCache();
  reschedule.mockReset();
  launchRun.mockReset();
});

afterAll(() => {
  resetSchedulerGlobals();
  delete process.env.PI_WORK_SCHEDULER_DB;
  delete process.env.PI_WORK_DATA_DIR;
  delete process.env.PI_CODING_AGENT_DIR;
  delete process.env.PI_WORK_LOG_FILE;
  globalThis.__piCreatedSpaceRoots = undefined;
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

describe("applyChange", () => {
  it("create 一次落库，来源是 agent:<sessionId>，并重排调度", async () => {
    const cap = capability();
    const result = await cap.applyChange("create", baseInput(), "session-7");

    expect(result.kind).toBe("create");
    expect(result.source).toBe("agent:session-7");
    expect(result.task?.source).toBe("agent:session-7");
    expect(result.summary).toContain("【定时任务 · 新建】");
    expect(result.cronText).toBe("每天 09:00");
    expect(cap.listTasks()).toHaveLength(1);
    expect(reschedule).toHaveBeenCalledTimes(1);
  });

  it("update 直接改 enabled", async () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    reschedule.mockReset();

    const result = await cap.applyChange("update", { id: task.id, enabled: false }, "s1");

    expect(result.task?.enabled).toBe(false);
    expect(cap.getTask(task.id)?.enabled).toBe(false);
    expect(reschedule).toHaveBeenCalledTimes(1);
  });

  it("run_now 交给执行器并记下运行", async () => {
    const cap = capability();
    const task = cap.createTask(baseInput());
    reschedule.mockReset();

    const result = await cap.applyChange("run_now", { id: task.id }, "s1");

    expect(result.runId).toBeTypeOf("string");
    expect(cap.listRuns(task.id)[0].id).toBe(result.runId);
    expect((launchRun.mock.calls[0][0] as ScheduledTask).id).toBe(task.id);
    expect(reschedule).not.toHaveBeenCalled();
  });

  it("把能力层的错误码原样抛出", async () => {
    const cap = capability();
    await expect(cap.applyChange("set_enabled", { id: "missing", enabled: false }, "s1")).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("listModels / listWorkspaces / listTools", () => {
  const models = {
    available: [{ provider: "anthropic", id: "claude-sonnet", name: "Claude Sonnet" }],
    thinkingLevels: { "anthropic:claude-sonnet": ["low", "high"] },
    defaultModel: { provider: "anthropic", modelId: "claude-sonnet" },
  };

  const catalog = (overrides: SchedulerCatalogDeps = {}): SchedulerCatalogDeps => ({
    readModels: async () => models,
    listTools: async () => [
      { name: "read", description: "read a file" },
      { name: "bash", description: null },
    ],
    readCwdToolSelection: () => ["read", "bash"] as ToolSelection,
    readAllowedRoots: async () => new Set([workspace]),
    ...overrides,
  });

  it("listModels 把注入的模型目录透出去", async () => {
    const cap = capabilityWithCatalog(catalog());
    await expect(cap.listModels()).resolves.toEqual({ catalog: models, error: null });
  });

  it("listModels 失败时降级为空目录并带上错误", async () => {
    const cap = capabilityWithCatalog(
      catalog({
        readModels: async () => {
          throw new Error("no runtime");
        },
      }),
    );

    await expect(cap.listModels()).resolves.toEqual({
      catalog: { available: [], thinkingLevels: {}, defaultModel: null },
      error: "no runtime",
    });
  });

  it("listWorkspaces 给出允许目录、默认工具集与哪个是服务端 cwd", async () => {
    const cap = capabilityWithCatalog(catalog({ readAllowedRoots: async () => new Set([process.cwd(), workspace]) }));

    const workspaceCatalog = await cap.listWorkspaces();

    expect(workspaceCatalog.serverCwd).toBe(process.cwd());
    expect(workspaceCatalog.roots.map((root) => root.path).sort()).toEqual([process.cwd(), workspace].sort());
    expect(workspaceCatalog.roots.find((root) => root.path === process.cwd())?.isServerCwd).toBe(true);
    expect(workspaceCatalog.roots.find((root) => root.path === workspace)?.isServerCwd).toBe(false);
    expect(workspaceCatalog.roots[0].defaultTools).toEqual(["read", "bash"]);
  });

  it("listTools 把 null 描述补成空串", async () => {
    const cap = capabilityWithCatalog(catalog());
    await expect(cap.listTools(workspace)).resolves.toEqual({
      tools: [
        { name: "read", description: "read a file" },
        { name: "bash", description: "" },
      ],
      error: null,
    });
  });

  it("listTools 失败时降级为空清单并带上错误", async () => {
    const cap = capabilityWithCatalog(
      catalog({
        listTools: async () => {
          throw new Error("probe exploded");
        },
      }),
    );

    await expect(cap.listTools(workspace)).resolves.toEqual({ tools: [], error: "probe exploded" });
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
