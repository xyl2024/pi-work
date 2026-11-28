import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invalidateAllowedRootsCache } from "@/lib/server/file-access";
import { registerChannel } from "@/lib/server/notifications/channel";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { CreateTaskInput, ScheduledTask } from "@/lib/server/scheduler/store";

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

async function codeOf(run: () => Promise<unknown> | unknown): Promise<string> {
  try {
    await run();
  } catch (error) {
    return (error as { code?: string }).code ?? "(no code)";
  }
  return "(resolved)";
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "pi-work-scheduler-proposals-"));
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

function richCreate(overrides: Partial<CreateTaskInput> = {}): CreateTaskInput {
  return baseCreate({
    name: "巡检测试",
    prompt: "跑一遍受影响的测试",
    thinkingLevel: "high",
    toolNames: ["read", "bash"],
    permissionMode: "full_access",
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

function withoutVolatile(task: ScheduledTask): Omit<ScheduledTask, "cron" | "nextRunAt" | "updatedAt"> {
  const rest: Partial<ScheduledTask> = { ...task };
  delete rest.cron;
  delete rest.nextRunAt;
  delete rest.updatedAt;
  return rest as Omit<ScheduledTask, "cron" | "nextRunAt" | "updatedAt">;
}

describe("提案只产票不写库", () => {
  it("摘要里含任务名、人话节奏、可读的下次运行时间、cwd、模型与权限档位", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());

    expect(ticket.kind).toBe("create");
    expect(ticket.proposeId).toMatch(/\S+/);
    expect(ticket.summary).toContain("喝水提醒");
    expect(ticket.summary).toContain("每天 09:00");
    expect(ticket.summary).toContain(allowedCwd);
    expect(ticket.summary).toContain("anthropic/claude-sonnet-4");
    expect(ticket.summary).toContain("auto_deny");
    expect(ticket.summary).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
    expect(ticket.nextRunAt).not.toBeNull();
    expect(new Date(ticket.nextRunAt!).getMinutes()).toBe(0);
    expect(new Date(ticket.nextRunAt!).getUTCHours()).toBe(9);
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("create 指定 enabled=false 时摘要写明停用，落库也是停用", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate({ enabled: false }));
    expect(ticket.nextRunAt).toBeNull();
    expect(ticket.summary).toContain("已停用");

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    const task = capability.listTasks()[0];
    expect(task.enabled).toBe(false);
    expect(task.nextRunAt).toBeNull();
  });

  it("权限档位是完整权限时摘要里有一句明确的话，而不是只出现一个词", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate({ permissionMode: "full_access" }));

    expect(ticket.summary).toContain("完整权限");
    expect(ticket.summary).toMatch(/完整权限[^\n]{15,}/);
  });

  it("允许根之外的 cwd 被拒绝，错误里列出允许的目录", async () => {
    const { capability } = await makeCapability();
    let message = "";
    try {
      await capability.proposeChange("create", baseCreate({ cwd: outsideCwd }));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain(allowedCwd);
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("update 把 cwd 改到允许根之外被拒绝，任务留在原地", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    let message = "";
    let code = "";
    try {
      await capability.proposeChange("update", { id: task.id, cwd: outsideCwd });
    } catch (error) {
      message = (error as Error).message;
      code = (error as { code?: string }).code ?? "";
    }

    expect(code).toBe("validation");
    expect(message).toContain(allowedCwd);
    expect(capability.getTask(task.id)?.cwd).toBe(allowedCwd);
  });

  it("update 把 cwd 改到允许根之内仍然产票", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    const inner = join(allowedCwd, "sub");
    mkdirSync(inner, { recursive: true });

    const ticket = await capability.proposeChange("update", { id: task.id, cwd: inner });

    expect(ticket.kind).toBe("update");
    expect(ticket.summary).toContain(inner);
  });

  it("同名任务被拒绝，回显已有任务的 id 与节奏", async () => {
    const { capability } = await makeCapability();
    const existing = capability.createTask(baseCreate());

    expect(await codeOf(() => capability.proposeChange("create", baseCreate()))).toBe("name_exists");
    let message = "";
    try {
      await capability.proposeChange("create", baseCreate());
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain(existing.id);
    expect(message).toContain("每天 09:00");
    expect(capability.listTasks()).toHaveLength(1);
  });
});

describe("摘要标出模型替用户选的默认值", () => {
  it("只给必填项时，每一项默认值都带标记，并写清工具集与超时", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", {
      name: "喝水提醒",
      cron: "0 9 * * *",
      cwd: allowedCwd,
      prompt: "提醒我喝水",
    });

    expect(ticket.summary).toContain("工具集【默认】：全部工具");
    expect(ticket.summary).toContain("超时【默认】：2 小时");
    expect(ticket.summary).toMatch(/权限档位【默认】：auto_deny/);
    expect(ticket.summary).toContain("模型【默认】");
    expect(ticket.summary).toContain("通知【默认】");
    expect(ticket.summary).toContain("标【默认】的项");
  });

  it("用户指定过的项不带默认标记", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", richCreate());

    expect(ticket.summary).toContain("工具集：read, bash");
    expect(ticket.summary).not.toContain("工具集【默认】");
    expect(ticket.summary).toContain("超时：10 分钟");
    expect(ticket.summary).not.toContain("超时【默认】");
    expect(ticket.summary).toContain("权限档位：完整权限");
    expect(ticket.summary).toContain("anthropic/claude-sonnet-4");
    expect(ticket.summary).not.toContain("模型【默认】");
    expect(ticket.summary).toContain("test-channel:user-1（成功 是 / 失败 是 / 超时 否）");
  });

  it("时区没指定时按默认标注，指定过就不标", async () => {
    const { capability } = await makeCapability();
    const plain = await capability.proposeChange("create", {
      name: "默认时区",
      cron: "0 9 * * *",
      cwd: allowedCwd,
      prompt: "提醒我喝水",
    });
    const explicit = await capability.proposeChange("create", baseCreate({ name: "指定时区", timezone: "Asia/Shanghai" }));

    expect(plain.summary).toContain("时区【默认】：UTC");
    expect(explicit.summary).toContain("时区：Asia/Shanghai");
    expect(explicit.summary).not.toContain("时区【默认】");
  });
});

describe("提案只对紧接着的那条用户回复有效", () => {
  it("提案之后又来了第二条用户消息，票据作废", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());
    const reply = ticket.proposedAt + 1;

    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, {
          sessionId: "s1",
          userMessageTimestamps: [ticket.proposedAt - 5000, reply, reply + 1000],
        }),
      ),
    ).toBe("proposal_user_turn_stale");
    expect(capability.listTasks()).toHaveLength(0);

    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [reply] }),
      ),
    ).toBe("(resolved)");
    expect(capability.listTasks()).toHaveLength(1);
  });

  it("否决之后只要再说一句话，同一张票就再也提交不了", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());
    const rejection = ticket.proposedAt + 1;
    const followUp = rejection + 1000;

    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, {
          sessionId: "s1",
          userMessageTimestamps: [rejection, followUp],
        }),
      ),
    ).toBe("proposal_user_turn_stale");
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("提案发生之前的用户消息不算回复", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());

    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, {
          sessionId: "s1",
          userMessageTimestamps: [ticket.proposedAt - 2000, ticket.proposedAt],
        }),
      ),
    ).toBe("proposal_user_turn_missing");
  });
});

describe("提交的四条硬校验", () => {
  it("未提案直接提交被拒绝", async () => {
    const { capability } = await makeCapability();
    expect(
      await codeOf(() => capability.commitProposal("", { sessionId: "s1", userMessageTimestamps: [Date.now()] })),
    ).toBe("proposal_missing");
  });

  it("票据未知被拒绝", async () => {
    const { capability } = await makeCapability();
    expect(
      await codeOf(() => capability.commitProposal("ticket-does-not-exist", { sessionId: "s1", userMessageTimestamps: [Date.now()] })),
    ).toBe("proposal_not_found");
  });

  it("票据已被用过被拒绝，且只建出一个任务", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());
    const auth = { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] };

    capability.commitProposal(ticket.proposeId, auth);
    expect(await codeOf(() => capability.commitProposal(ticket.proposeId, auth))).toBe("proposal_consumed");
    expect(capability.listTasks()).toHaveLength(1);
  });

  it("票据过期被拒绝", async () => {
    let now = Date.now();
    const { capability } = await makeCapability(() => now);
    const ticket = await capability.proposeChange("create", baseCreate());
    now += 31 * 60 * 1000;

    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] }),
      ),
    ).toBe("proposal_expired");
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("提案之后没有用户回合被拒绝，有则通过", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());

    expect(
      await codeOf(() => capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [] })),
    ).toBe("proposal_user_turn_missing");
    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt] }),
      ),
    ).toBe("proposal_user_turn_missing");
    expect(capability.listTasks()).toHaveLength(0);

    const result = capability.commitProposal(ticket.proposeId, {
      sessionId: "s1",
      userMessageTimestamps: [ticket.proposedAt + 1],
    });
    expect(result.task?.name).toBe("喝水提醒");
    expect(capability.listTasks()).toHaveLength(1);
  });

  it("五种拒绝码互不相同", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());
    const codes = new Set<string>([
      await codeOf(() => capability.commitProposal("", { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] })),
      await codeOf(() => capability.commitProposal("nope", { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] })),
      await codeOf(() => capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [] })),
    ]);

    const second = await capability.proposeChange("create", baseCreate({ name: "第二个" }));
    capability.commitProposal(second.proposeId, { sessionId: "s1", userMessageTimestamps: [second.proposedAt + 1] });
    codes.add(await codeOf(() => capability.commitProposal(second.proposeId, { sessionId: "s1", userMessageTimestamps: [second.proposedAt + 2] })));

    const third = await capability.proposeChange("create", baseCreate({ name: "第三个" }));
    codes.add(
      await codeOf(() =>
        capability.commitProposal(third.proposeId, {
          sessionId: "s1",
          userMessageTimestamps: [third.proposedAt + 1],
          payload: baseCreate({ name: "第三个", permissionMode: "full_access" }),
        }),
      ),
    );

    expect(codes.size).toBe(5);
  });
});

describe("提案与提交内容必须一致", () => {
  it("权限档位被调高时拒绝，且列表里没有残留", async () => {
    const { capability } = await makeCapability();
    const proposed = baseCreate({ permissionMode: "auto_deny" });
    const ticket = await capability.proposeChange("create", proposed);

    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, {
          sessionId: "s1",
          userMessageTimestamps: [ticket.proposedAt + 1],
          payload: { ...proposed, permissionMode: "full_access" },
        }),
      ),
    ).toBe("proposal_payload_mismatch");
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("提交相同内容时通过", async () => {
    const { capability } = await makeCapability();
    const proposed = baseCreate({ permissionMode: "auto_deny" });
    const ticket = await capability.proposeChange("create", proposed);

    const result = capability.commitProposal(ticket.proposeId, {
      sessionId: "s1",
      userMessageTimestamps: [ticket.proposedAt + 1],
      payload: { ...proposed },
    });
    expect(result.task?.permissionMode).toBe("auto_deny");
  });
});

describe("落库与调度", () => {
  it("提交后任务出现在列表里，nextRunAt 正确，调度被重算", async () => {
    const { capability, reschedules } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());
    const before = reschedules();

    const result = capability.commitProposal(ticket.proposeId, {
      sessionId: "s1",
      userMessageTimestamps: [ticket.proposedAt + 1],
    });

    const tasks = capability.listTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0].id).toBe(result.task?.id);
    expect(tasks[0].nextRunAt).toBe(ticket.nextRunAt);
    expect(tasks[0].permissionMode).toBe("auto_deny");
    expect(reschedules()).toBeGreaterThan(before);
  });

  it("来源字段区分对话创建与界面创建", async () => {
    const { capability } = await makeCapability();
    const fromChat = await capability.proposeChange("create", baseCreate({ name: "对话建的" }));
    capability.commitProposal(fromChat.proposeId, { sessionId: "session-42", userMessageTimestamps: [fromChat.proposedAt + 1] });
    capability.createTask(baseCreate({ name: "界面建的" }));

    const sources = Object.fromEntries(capability.listTasks().map((task) => [task.name, task.source]));
    expect(sources["对话建的"]).toBe("agent:session-42");
    expect(sources["界面建的"]).toBe("ui");
  });
});

describe("非 create 提案的骨架", () => {
  it("目标不存在时 proposal 报 not_found", async () => {
    const { capability } = await makeCapability();
    expect(await codeOf(() => capability.proposeChange("delete", { id: "missing" }))).toBe("not_found");
    expect(await codeOf(() => capability.proposeChange("set_enabled", { id: "missing", enabled: false }))).toBe(
      "not_found",
    );
    expect(await codeOf(() => capability.proposeChange("run_now", { id: "missing" }))).toBe("not_found");
  });

  it("删除提案提交后任务消失", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    const ticket = await capability.proposeChange("delete", { id: task.id });

    expect(ticket.summary).toContain("喝水提醒");
    expect(ticket.summary).toContain("每天 09:00");
    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("暂停提案提交后任务被停用", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    const ticket = await capability.proposeChange("set_enabled", { id: task.id, enabled: false });

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    const after = capability.listTasks()[0];
    expect(after.enabled).toBe(false);
    expect(after.nextRunAt).toBeNull();
  });
});

describe("对话内删除", () => {
  it("摘要里有任务名、cron 的人话节奏与不可恢复的提示", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate({ cron: "30 7 * * 1-5" }));
    const before = capability.listTasks().length;

    const ticket = await capability.proposeChange("delete", { id: task.id });

    expect(ticket.kind).toBe("delete");
    expect(ticket.targetId).toBe(task.id);
    expect(ticket.summary).toContain(task.name);
    expect(ticket.summary).toContain("每个工作日 07:30");
    expect(ticket.summary).toContain("不可恢复");
    expect(ticket.cronText).toBe("每个工作日 07:30");
    expect(capability.listTasks()).toHaveLength(before);
  });

  it("回绝后任务与它的运行历史都还在", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    capability.runNow(task.id);
    const runsBefore = capability.listRuns(task.id);
    expect(runsBefore).toHaveLength(1);

    await capability.proposeChange("delete", { id: task.id });

    expect(capability.listTasks()).toHaveLength(1);
    expect(capability.getTask(task.id)?.name).toBe("喝水提醒");
    expect(capability.listRuns(task.id)).toEqual(runsBefore);
  });

  it("提交后任务与运行历史一起消失，列表里立刻看不到", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    capability.runNow(task.id);
    const ticket = await capability.proposeChange("delete", { id: task.id });

    const result = capability.commitProposal(ticket.proposeId, {
      sessionId: "s1",
      userMessageTimestamps: [ticket.proposedAt + 1],
    });

    expect(result.kind).toBe("delete");
    expect(result.task).toBeNull();
    expect(capability.listTasks()).toHaveLength(0);
    expect(capability.getTask(task.id)).toBeNull();
    expect(await codeOf(() => capability.listRuns(task.id))).toBe("not_found");

    const { listRuns: listRunsInStore } = await import("@/lib/server/scheduler/store");
    expect(listRunsInStore(task.id)).toHaveLength(0);
  });
});

describe("对话内立即运行", () => {
  it("摘要指明是哪个任务将立刻执行，并说明代价", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate({ name: "新闻摘要", cron: "0 */2 * * *" }));
    const other = capability.createTask(baseCreate({ name: "周报", cron: "0 18 * * 5" }));

    const ticket = await capability.proposeChange("run_now", { id: task.id });

    expect(ticket.kind).toBe("run_now");
    expect(ticket.targetId).toBe(task.id);
    expect(ticket.summary).toContain("新闻摘要");
    expect(ticket.summary).not.toContain(other.name);
    expect(ticket.summary).toContain("每 2 小时");
    expect(ticket.summary).toMatch(/将立刻执行[^\n]*消耗/);
  });

  it("回绝后没有运行记录产生，也没有真正起跑", async () => {
    const { capability, launches } = await makeCapability();
    const task = capability.createTask(baseCreate());
    const before = launches().length;

    await capability.proposeChange("run_now", { id: task.id });

    expect(capability.listRuns(task.id)).toHaveLength(0);
    expect(launches()).toHaveLength(before);
    expect(capability.getTask(task.id)?.nextRunAt).not.toBeNull();
  });

  it("提交后产生一条运行记录，形状与界面上手动运行一致", async () => {
    const { capability, launches } = await makeCapability();
    const manualTask = capability.createTask(baseCreate({ name: "手动跑的" }));
    const proposedTask = capability.createTask(baseCreate({ name: "对话跑的" }));

    const manual = capability.runNow(manualTask.id);
    const manualRun = capability.listRuns(manualTask.id)[0];
    expect(manualRun.id).toBe(manual.runId);

    const before = capability.getTask(proposedTask.id)!;
    const ticket = await capability.proposeChange("run_now", { id: proposedTask.id });
    const result = capability.commitProposal(ticket.proposeId, {
      sessionId: "s1",
      userMessageTimestamps: [ticket.proposedAt + 1],
    });

    const runs = capability.listRuns(proposedTask.id);
    expect(runs).toHaveLength(1);
    expect(runs[0].id).toBe(result.runId);
    expect(runs[0].taskId).toBe(proposedTask.id);
    expect(launches().at(-1)).toEqual({ taskId: proposedTask.id, runId: result.runId });

    const shape = (run: typeof manualRun) => ({ ...run, id: "<id>", taskId: "<task>", startedAt: 0 });
    expect(shape(runs[0])).toEqual(shape(manualRun));
    expect(runs[0].status).toBe("running");
    expect(runs[0].endedAt).toBeNull();

    const after = capability.getTask(proposedTask.id)!;
    expect(after.nextRunAt).toBe(before.nextRunAt);
    expect(after.cron).toBe(before.cron);
    expect(after.enabled).toBe(before.enabled);
  });
});

describe("删除与立即运行受同一套判定约束", () => {
  it("每种 kind 的五条拒绝路径各自拿到不同错误码", async () => {
    let now = Date.parse("2026-03-01T04:00:00.000Z");
    const { capability } = await makeCapability(() => now);
    let seq = 0;
    const fresh = () => ({ id: capability.createTask(baseCreate({ name: `任务-${++seq}` })).id });
    const auth = (ticket: { proposedAt: number }) => ({ sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });

    for (const kind of ["delete", "run_now"] as const) {
      const codes = new Set<string>();

      const unknown = await capability.proposeChange(kind, fresh());
      codes.add(await codeOf(() => capability.commitProposal("ticket-unknown", auth(unknown))));

      const consumedTarget = fresh();
      const consumed = await capability.proposeChange(kind, consumedTarget);
      capability.commitProposal(consumed.proposeId, auth(consumed));
      codes.add(await codeOf(() => capability.commitProposal(consumed.proposeId, auth(consumed))));

      const missingTurn = await capability.proposeChange(kind, fresh());
      codes.add(
        await codeOf(() => capability.commitProposal(missingTurn.proposeId, { sessionId: "s1", userMessageTimestamps: [] })),
      );

      const mismatch = await capability.proposeChange(kind, fresh());
      codes.add(
        await codeOf(() =>
          capability.commitProposal(mismatch.proposeId, { ...auth(mismatch), payload: { id: "some-other-task" } }),
        ),
      );

      const expiring = await capability.proposeChange(kind, fresh());
      now += 31 * 60 * 1000;
      codes.add(await codeOf(() => capability.commitProposal(expiring.proposeId, auth(expiring))));

      expect([...codes].sort()).toEqual([
        "proposal_consumed",
        "proposal_expired",
        "proposal_not_found",
        "proposal_payload_mismatch",
        "proposal_user_turn_missing",
      ]);
    }
  });

  it("被拒绝的提交不留下副作用", async () => {
    const { capability, launches } = await makeCapability();
    const task = capability.createTask(baseCreate());
    const before = capability.listTasks();

    const deleteTicket = await capability.proposeChange("delete", { id: task.id });
    await codeOf(() => capability.commitProposal(deleteTicket.proposeId, { sessionId: "s1", userMessageTimestamps: [] }));
    expect(capability.listTasks()).toEqual(before);

    const runTicket = await capability.proposeChange("run_now", { id: task.id });
    await codeOf(() => capability.commitProposal(runTicket.proposeId, { sessionId: "s1", userMessageTimestamps: [] }));
    expect(capability.listRuns(task.id)).toHaveLength(0);
    expect(launches()).toHaveLength(0);
  });
});

describe("目标不存在时不产生票据副作用", () => {
  for (const kind of ["delete", "run_now"] as const) {
    it(`${kind}: 报稳定的 not_found，且不落库、不产票据`, async () => {
      const { capability, launches } = await makeCapability();
      const task = capability.createTask(baseCreate());

      let code = "";
      let message = "";
      try {
        await capability.proposeChange(kind, { id: "no-such-task" });
      } catch (error) {
        code = (error as { code?: string }).code ?? "";
        message = (error as Error).message;
      }
      expect(code).toBe("not_found");
      expect(message).toContain("no-such-task");
      expect(capability.listTasks()).toHaveLength(1);
      expect(capability.listRuns(task.id)).toHaveLength(0);
      expect(launches()).toHaveLength(0);

      const real = await capability.proposeChange(kind, { id: task.id });
      expect(real.targetId).toBe(task.id);
    });
  }
});

describe("改任务：严格部分更新", () => {
  it("只提交新的 cron 时，其余配置字段在落库后逐项保持原值", async () => {
    const { capability, reschedules } = await makeCapability();
    const task = capability.createTask(richCreate());
    const before = reschedules();

    const ticket = await capability.proposeChange("update", { id: task.id, cron: "30 21 * * *" });
    expect(ticket.kind).toBe("update");
    expect(ticket.targetId).toBe(task.id);
    expect(ticket.summary).toContain(task.name);
    expect(ticket.summary).toContain("每天 09:00");
    expect(ticket.summary).toContain("每天 21:30");
    expect(ticket.summary).toContain("未列出的字段保持原值");
    expect(capability.listTasks()[0]).toEqual(task);

    const result = capability.commitProposal(ticket.proposeId, {
      sessionId: "s1",
      userMessageTimestamps: [ticket.proposedAt + 1],
    });

    const after = capability.listTasks()[0];
    expect(after.cron).toBe("30 21 * * *");
    expect(after.nextRunAt).toBe(ticket.nextRunAt);
    expect(after.nextRunAt).not.toBe(task.nextRunAt);
    expect(reschedules()).toBeGreaterThan(before);
    expect(withoutVolatile(after)).toEqual(withoutVolatile(task));
    expect(result.task?.cron).toBe("30 21 * * *");
  });

  it("update 的 provider 与 modelId 必须成对出现，单给一个就拒绝", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    expect(await codeOf(() => capability.proposeChange("update", { id: task.id, modelId: "claude-opus-4" }))).toBe(
      "validation",
    );
    expect(await codeOf(() => capability.proposeChange("update", { id: task.id, provider: "openai" }))).toBe(
      "validation",
    );
    expect(capability.getTask(task.id)).toEqual(task);
  });

  it("update 成对给模型时摘要与落库都是同一对", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());

    const ticket = await capability.proposeChange("update", {
      id: task.id,
      provider: "openai",
      modelId: "gpt-5",
    });
    expect(ticket.summary).toContain("openai/gpt-5");

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    const after = capability.getTask(task.id)!;
    expect([after.provider, after.modelId]).toEqual(["openai", "gpt-5"]);
  });

  it("通知目标在产票阶段就校验：未知渠道被拒绝，库不变", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    const unknownChannel = {
      onSuccess: true,
      onError: false,
      onTimeout: false,
      channels: [{ type: "no-such-channel", recipientId: "user-1" }],
    };

    expect(await codeOf(() => capability.proposeChange("create", richCreate({ name: "通知", notification: unknownChannel })))).toBe(
      "validation",
    );
    expect(await codeOf(() => capability.proposeChange("update", { id: task.id, notification: unknownChannel }))).toBe(
      "validation",
    );
    expect(capability.listTasks()).toHaveLength(1);
    expect(capability.getTask(task.id)?.notification).toBeNull();
  });

  it("update 换成另一个通知目标时摘要与落库一致", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    const ticket = await capability.proposeChange("update", {
      id: task.id,
      notification: {
        onSuccess: false,
        onError: true,
        onTimeout: true,
        channels: [{ type: "test-channel", recipientId: "user-2" }],
      },
    });
    expect(ticket.summary).toContain("test-channel:user-2");

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    const after = capability.getTask(task.id)!;
    expect(after.notification).toEqual({
      onSuccess: false,
      onError: true,
      onTimeout: true,
      channels: [{ type: "test-channel", recipientId: "user-2" }],
    });
  });

  it("只提交新的 prompt 时其余字段不动，摘要里能看到旧值与新值", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    const ticket = await capability.proposeChange("update", { id: task.id, prompt: "换成新的活" });
    expect(ticket.summary).toContain("跑一遍受影响的测试");
    expect(ticket.summary).toContain("换成新的活");

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    const after = capability.listTasks()[0];
    expect(after.prompt).toBe("换成新的活");
    expect({ ...withoutVolatile(after), prompt: task.prompt }).toEqual(withoutVolatile(task));
  });
});

describe("改任务：显式清空", () => {
  it("清空的项落成 null，其余字段不动，摘要里写的是清空而不是改成默认", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    const ticket = await capability.proposeChange("update", {
      id: task.id,
      provider: null,
      modelId: null,
      thinkingLevel: null,
      toolNames: null,
      maxLifetimeMs: null,
      notification: null,
    });

    expect(ticket.summary).toMatch(/模型：anthropic\/claude-sonnet-4 → 清空/);
    expect(ticket.summary).toMatch(/推理档位：high → 清空/);
    expect(ticket.summary).toMatch(/工具集：read, bash → 清空/);
    expect(ticket.summary).toMatch(/超时：[^\n]*→ 清空/);
    expect(ticket.summary).toMatch(/通知：[^\n]*→ 清空/);
    expect(ticket.summary).not.toMatch(/→ 默认[^2]/);

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    const after = capability.listTasks()[0];
    expect(after.provider).toBeNull();
    expect(after.modelId).toBeNull();
    expect(after.thinkingLevel).toBeNull();
    expect(after.toolNames).toBeNull();
    expect(after.maxLifetimeMs).toBeNull();
    expect(after.notification).toBeNull();
    expect(withoutVolatile(after)).toEqual({
      ...withoutVolatile(task),
      provider: null,
      modelId: null,
      thinkingLevel: null,
      toolNames: null,
      maxLifetimeMs: null,
      notification: null,
    });
  });

  it("清空单独一项时剩下的项保持原值", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    const ticket = await capability.proposeChange("update", { id: task.id, toolNames: null });
    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });

    const after = capability.listTasks()[0];
    expect(after.toolNames).toBeNull();
    expect(after.maxLifetimeMs).toBe(task.maxLifetimeMs);
    expect(after.notification).toEqual(task.notification);
    expect(after.provider).toBe(task.provider);
  });
});

describe("暂停与恢复", () => {
  it("暂停提案的摘要只含任务名与将要变成的状态，停用后唤醒时间为空", async () => {
    const { capability, reschedules } = await makeCapability();
    const task = capability.createTask(richCreate());
    const before = reschedules();

    const ticket = await capability.proposeChange("set_enabled", { id: task.id, enabled: false });
    expect(ticket.summary).toContain(task.name);
    expect(ticket.summary).toContain("启用 → 停用");
    expect(ticket.summary).not.toContain("下次运行");
    expect(ticket.summary).not.toContain("每天 09:00");
    expect(ticket.summary).not.toContain("* * *");
    expect(ticket.nextRunAt).toBeNull();
    expect(capability.listTasks()[0]).toEqual(task);

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    const paused = capability.listTasks()[0];
    expect(paused.enabled).toBe(false);
    expect(paused.nextRunAt).toBeNull();
    expect(reschedules()).toBeGreaterThan(before);
    expect({ ...withoutVolatile(paused), enabled: task.enabled }).toEqual(withoutVolatile(task));
  });

  it("恢复提案重新算出唤醒时间，摘要只含任务名与将要变成的状态", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate({ enabled: false }));
    expect(task.nextRunAt).toBeNull();

    const ticket = await capability.proposeChange("set_enabled", { id: task.id, enabled: true });
    expect(ticket.summary).toContain(task.name);
    expect(ticket.summary).toContain("停用 → 启用");
    expect(ticket.summary).not.toContain("下次运行");
    expect(ticket.nextRunAt).not.toBeNull();

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    const resumed = capability.listTasks()[0];
    expect(resumed.enabled).toBe(true);
    expect(resumed.nextRunAt).toBe(ticket.nextRunAt);
    expect(resumed.nextRunAt).toBeGreaterThan(Date.now());
  });
});

describe("改不存在的任务", () => {
  it("update 与 set_enabled 都返回 not_found，且列表与调度都不受影响", async () => {
    const { capability, reschedules } = await makeCapability();
    const task = capability.createTask(richCreate());
    const before = reschedules();

    expect(await codeOf(() => capability.proposeChange("update", { id: "missing", cron: "0 10 * * *" }))).toBe(
      "not_found",
    );
    expect(await codeOf(() => capability.proposeChange("set_enabled", { id: "missing", enabled: false }))).toBe(
      "not_found",
    );

    expect(capability.listTasks()).toHaveLength(1);
    expect(capability.listTasks()[0]).toEqual(task);
    expect(reschedules()).toBe(before);
  });
});

describe("改任务的提交判定与创建同源", () => {
  it("update 提案与提交内容不一致时拒绝，任务不变", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());
    const ticket = await capability.proposeChange("update", { id: task.id, cron: "0 10 * * *" });

    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, {
          sessionId: "s1",
          userMessageTimestamps: [ticket.proposedAt + 1],
          payload: { id: task.id, prompt: "偷换成别的活" },
        }),
      ),
    ).toBe("proposal_payload_mismatch");
    expect(capability.listTasks()[0]).toEqual(task);
  });

  it("update 提案之后没有用户回合时拒绝，任务不变", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());
    const ticket = await capability.proposeChange("update", { id: task.id, cron: "0 10 * * *" });

    expect(
      await codeOf(() => capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [] })),
    ).toBe("proposal_user_turn_missing");
    expect(capability.listTasks()[0]).toEqual(task);

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [ticket.proposedAt + 1] });
    expect(capability.listTasks()[0].cron).toBe("0 10 * * *");
  });

  it("set_enabled 提案同样要求用户回合与一致的 payload", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());
    const ticket = await capability.proposeChange("set_enabled", { id: task.id, enabled: false });

    expect(
      await codeOf(() => capability.commitProposal(ticket.proposeId, { sessionId: "s1", userMessageTimestamps: [] })),
    ).toBe("proposal_user_turn_missing");
    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, {
          sessionId: "s1",
          userMessageTimestamps: [ticket.proposedAt + 1],
          payload: { id: task.id, enabled: true },
        }),
      ),
    ).toBe("proposal_payload_mismatch");
    expect(capability.listTasks()[0].enabled).toBe(true);

    capability.commitProposal(ticket.proposeId, {
      sessionId: "s1",
      userMessageTimestamps: [ticket.proposedAt + 1],
      payload: { id: task.id, enabled: false },
    });
    expect(capability.listTasks()[0].enabled).toBe(false);
  });
});
