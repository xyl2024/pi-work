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
}

async function makeCapability(now?: () => number): Promise<Harness> {
  const { createSchedulerCapability } = await import("@/lib/server/scheduler/capability");
  let count = 0;
  const capability = createSchedulerCapability({
    ...(now ? { now } : {}),
    reschedule: () => {
      count += 1;
    },
    launchRun: () => {},
  });
  return { capability, reschedules: () => count };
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

describe("提交的四条硬校验", () => {
  it("未提案直接提交被拒绝", async () => {
    const { capability } = await makeCapability();
    expect(
      await codeOf(() => capability.commitProposal("", { sessionId: "s1", lastUserMessageAt: Date.now() })),
    ).toBe("proposal_missing");
  });

  it("票据未知被拒绝", async () => {
    const { capability } = await makeCapability();
    expect(
      await codeOf(() => capability.commitProposal("ticket-does-not-exist", { sessionId: "s1", lastUserMessageAt: Date.now() })),
    ).toBe("proposal_not_found");
  });

  it("票据已被用过被拒绝，且只建出一个任务", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());
    const auth = { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 };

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
        capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 }),
      ),
    ).toBe("proposal_expired");
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("提案之后没有用户回合被拒绝，有则通过", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());

    expect(
      await codeOf(() => capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: null })),
    ).toBe("proposal_user_turn_missing");
    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt }),
      ),
    ).toBe("proposal_user_turn_missing");
    expect(capability.listTasks()).toHaveLength(0);

    const result = capability.commitProposal(ticket.proposeId, {
      sessionId: "s1",
      lastUserMessageAt: ticket.proposedAt + 1,
    });
    expect(result.task?.name).toBe("喝水提醒");
    expect(capability.listTasks()).toHaveLength(1);
  });

  it("五种拒绝码互不相同", async () => {
    const { capability } = await makeCapability();
    const ticket = await capability.proposeChange("create", baseCreate());
    const codes = new Set<string>([
      await codeOf(() => capability.commitProposal("", { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 })),
      await codeOf(() => capability.commitProposal("nope", { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 })),
      await codeOf(() => capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: null })),
    ]);

    const second = await capability.proposeChange("create", baseCreate({ name: "第二个" }));
    capability.commitProposal(second.proposeId, { sessionId: "s1", lastUserMessageAt: second.proposedAt + 1 });
    codes.add(await codeOf(() => capability.commitProposal(second.proposeId, { sessionId: "s1", lastUserMessageAt: second.proposedAt + 2 })));

    const third = await capability.proposeChange("create", baseCreate({ name: "第三个" }));
    codes.add(
      await codeOf(() =>
        capability.commitProposal(third.proposeId, {
          sessionId: "s1",
          lastUserMessageAt: third.proposedAt + 1,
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
          lastUserMessageAt: ticket.proposedAt + 1,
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
      lastUserMessageAt: ticket.proposedAt + 1,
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
      lastUserMessageAt: ticket.proposedAt + 1,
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
    capability.commitProposal(fromChat.proposeId, { sessionId: "session-42", lastUserMessageAt: fromChat.proposedAt + 1 });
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
    capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 });
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("暂停提案提交后任务被停用", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(baseCreate());
    const ticket = await capability.proposeChange("set_enabled", { id: task.id, enabled: false });

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 });
    const after = capability.listTasks()[0];
    expect(after.enabled).toBe(false);
    expect(after.nextRunAt).toBeNull();
  });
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
      lastUserMessageAt: ticket.proposedAt + 1,
    });

    const after = capability.listTasks()[0];
    expect(after.cron).toBe("30 21 * * *");
    expect(after.nextRunAt).toBe(ticket.nextRunAt);
    expect(after.nextRunAt).not.toBe(task.nextRunAt);
    expect(reschedules()).toBeGreaterThan(before);
    expect(withoutVolatile(after)).toEqual(withoutVolatile(task));
    expect(result.task?.cron).toBe("30 21 * * *");
  });

  it("只提交新的 prompt 时其余字段不动，摘要里能看到旧值与新值", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());

    const ticket = await capability.proposeChange("update", { id: task.id, prompt: "换成新的活" });
    expect(ticket.summary).toContain("跑一遍受影响的测试");
    expect(ticket.summary).toContain("换成新的活");

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 });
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

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 });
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
    capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 });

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

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 });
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

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 });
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
          lastUserMessageAt: ticket.proposedAt + 1,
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
      await codeOf(() => capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: null })),
    ).toBe("proposal_user_turn_missing");
    expect(capability.listTasks()[0]).toEqual(task);

    capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: ticket.proposedAt + 1 });
    expect(capability.listTasks()[0].cron).toBe("0 10 * * *");
  });

  it("set_enabled 提案同样要求用户回合与一致的 payload", async () => {
    const { capability } = await makeCapability();
    const task = capability.createTask(richCreate());
    const ticket = await capability.proposeChange("set_enabled", { id: task.id, enabled: false });

    expect(
      await codeOf(() => capability.commitProposal(ticket.proposeId, { sessionId: "s1", lastUserMessageAt: null })),
    ).toBe("proposal_user_turn_missing");
    expect(
      await codeOf(() =>
        capability.commitProposal(ticket.proposeId, {
          sessionId: "s1",
          lastUserMessageAt: ticket.proposedAt + 1,
          payload: { id: task.id, enabled: true },
        }),
      ),
    ).toBe("proposal_payload_mismatch");
    expect(capability.listTasks()[0].enabled).toBe(true);

    capability.commitProposal(ticket.proposeId, {
      sessionId: "s1",
      lastUserMessageAt: ticket.proposedAt + 1,
      payload: { id: task.id, enabled: false },
    });
    expect(capability.listTasks()[0].enabled).toBe(false);
  });
});
