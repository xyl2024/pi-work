import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invalidateAllowedRootsCache } from "@/lib/server/file-access";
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
