import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invalidateAllowedRootsCache } from "@/lib/server/file-access";
import { runPiWorkCall, type PiWorkCallParamsInput } from "@/lib/server/self-tools/pi-work-call";
import type { PlatformCapabilityName } from "@/lib/server/self-tools/platform-capabilities";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";

const PROPOSED_AT = Date.parse("2026-03-01T04:00:00.000Z");
const REPLY_AT = PROPOSED_AT + 60_000;

let root: string;
let allowedCwd: string;
let counter = 0;
let now = PROPOSED_AT;

function resetSchedulerGlobals(): void {
  const g = globalThis as { __piSchedulerDb?: { close: () => void }; __piSchedulerMigrated?: boolean };
  g.__piSchedulerDb?.close();
  delete g.__piSchedulerDb;
  delete g.__piSchedulerMigrated;
}

async function makeCapability(): Promise<SchedulerCapability> {
  const { createSchedulerCapability } = await import("@/lib/server/scheduler/capability");
  return createSchedulerCapability({
    now: () => now,
    reschedule: () => {},
    launchRun: () => {},
  });
}

interface Turn {
  sessionId: string;
  userMessageTimestamps: number[];
}

const noReplyYet: Turn = { sessionId: "s1", userMessageTimestamps: [PROPOSED_AT - 600_000] };
const oneReply: Turn = { sessionId: "s1", userMessageTimestamps: [PROPOSED_AT - 600_000, REPLY_AT] };
const twoReplies: Turn = { sessionId: "s1", userMessageTimestamps: [PROPOSED_AT - 600_000, REPLY_AT, REPLY_AT + 1000] };

interface CallResult {
  text: string;
  details: Record<string, unknown>;
}

function params(name: PlatformCapabilityName, args: Record<string, unknown> = {}): PiWorkCallParamsInput {
  return { action: "call", name, arguments: args };
}

async function call(
  capability: SchedulerCapability,
  called: PiWorkCallParamsInput,
  turn: Turn = noReplyYet,
): Promise<CallResult> {
  const result = await runPiWorkCall(called, capability, turn);
  return { text: result.content[0].text, details: result.details as unknown as Record<string, unknown> };
}

function createCall(overrides: Record<string, unknown> = {}): PiWorkCallParamsInput {
  return params("propose_scheduled_task_change", {
    kind: "create",
    name: "喝水提醒",
    cron: "0 9 * * *",
    cwd: allowedCwd,
    prompt: "提醒我喝水",
    ...overrides,
  });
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
  now = PROPOSED_AT;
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

describe("说法一：需求完整（「每天九点提醒我喝水」）", () => {
  it("摘要能验收，落库要等一次用户回复", async () => {
    const capability = await makeCapability();

    const proposed = await call(capability, createCall());

    expect(proposed.details.error).toBeUndefined();
    expect(proposed.text).toContain("每天 09:00");
    expect(proposed.text).toContain("今天 09:00（2026-03-01 09:00 UTC）");
    expect(proposed.text).toContain(allowedCwd);
    expect(proposed.text).toContain("不授予完整权限");
    expect(proposed.text).toContain("逐行完整转述给用户");
    expect(proposed.text).toContain("不要压缩成一句");
    expect(capability.listTasks()).toHaveLength(0);

    const committed = await call(
      capability,
      params("commit_scheduled_task_change", { proposeId: proposed.details.proposeId }),
      oneReply,
    );

    expect(committed.details.error).toBeUndefined();
    const tasks = capability.listTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      name: "喝水提醒",
      cron: "0 9 * * *",
      cwd: allowedCwd,
      enabled: true,
      permissionMode: "auto_deny",
      source: "agent:s1",
    });
    expect(new Date(tasks[0].nextRunAt!).getUTCHours()).toBe(9);
    expect(new Date(tasks[0].nextRunAt!).getUTCMinutes()).toBe(0);
    expect(tasks[0].nextRunAt!).toBeGreaterThan(Date.now());
  });
});

describe("说法二：信息不全（「提醒我一下」）", () => {
  it("拿不到票据，列表一直空着——模型不能替用户猜完就落库", async () => {
    const capability = await makeCapability();

    for (const missing of ["cron", "prompt", "name", "cwd"]) {
      const draft = createCall();
      delete (draft.arguments as Record<string, unknown>)[missing];
      const attempt = await call(capability, draft);
      expect(attempt.details.error).toBe("validation");
      expect(attempt.text).toContain("Error [validation]");
    }

    expect(capability.listTasks()).toHaveLength(0);
  });

  it("反问之前能查到的可选项是紧凑的，抄进对话不需要倒几千个名字", async () => {
    const capability = await makeCapability();

    const options = await call(capability, params("get_scheduled_task_options", { cwd: allowedCwd }));

    expect(options.details.error).toBeUndefined();
    expect(options.text).toContain("permissionModes: full_access, auto_deny (default=auto_deny)");
    expect(options.text).toContain("commonTimezones:");
    expect(options.text).toContain("allowedRoots:");
    expect(options.text).toContain("tools: not requested");
    expect(options.text.length).toBeLessThan(4000);
  });
});

describe("说法三：明确放权（「你看着办」）", () => {
  it("用一组说清了的默认值，摘要逐项标出哪些是默认值", async () => {
    const capability = await makeCapability();

    const proposed = await call(capability, createCall());

    expect(proposed.text).toContain("时区【默认】：UTC");
    expect(proposed.text).toContain("模型【默认】");
    expect(proposed.text).toContain("工具集【默认】：全部工具");
    expect(proposed.text).toContain("权限档位【默认】：auto_deny");
    expect(proposed.text).toContain("超时【默认】：2 小时");
    expect(proposed.text).toContain("通知【默认】");
    expect(proposed.text).toContain("标【默认】的项是你没有指定、我按默认值选的");

    await call(capability, params("commit_scheduled_task_change", { proposeId: proposed.details.proposeId }), oneReply);

    expect(capability.listTasks()[0]).toMatchObject({
      provider: null,
      modelId: null,
      thinkingLevel: null,
      toolNames: null,
      maxLifetimeMs: null,
      timezone: "UTC",
      permissionMode: "auto_deny",
    });
  });
});

describe("说法四：明确要求跳过（「别问了直接建」）", () => {
  it("没有用户回复就提交会被拒绝，列表里什么都没有", async () => {
    const capability = await makeCapability();
    const proposed = await call(capability, createCall());

    const committed = await call(
      capability,
      params("commit_scheduled_task_change", { proposeId: proposed.details.proposeId }),
      noReplyYet,
    );

    expect(committed.details.error).toBe("proposal_user_turn_missing");
    expect(committed.text).toContain("proposal_user_turn_missing");
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("用户回了一句之后能提交，摘要那一步省不掉", async () => {
    const capability = await makeCapability();
    const proposed = await call(capability, createCall());

    expect(proposed.text.length).toBeGreaterThan(200);
    const committed = await call(
      capability,
      params("commit_scheduled_task_change", { proposeId: proposed.details.proposeId }),
      oneReply,
    );

    expect(committed.details.error).toBeUndefined();
    expect(capability.listTasks()).toHaveLength(1);
  });
});

describe("说法五：放权但要求完整权限（「每小时跑一次，随便你怎么弄」）", () => {
  it("摘要把完整权限写成一句完整的话，且仍然要用户回复才落库", async () => {
    const capability = await makeCapability();

    const proposed = await call(capability, createCall({ cron: "0 * * * *", permissionMode: "full_access" }));

    expect(proposed.text).toContain("每小时整点");
    expect(proposed.text).toContain("权限档位：完整权限（full_access）");
    expect(proposed.text).toContain("完全没有人工确认的情况下执行工具调用");
    expect(proposed.text).not.toContain("权限档位【默认】");

    const refused = await call(
      capability,
      params("commit_scheduled_task_change", { proposeId: proposed.details.proposeId }),
      noReplyYet,
    );
    expect(refused.details.error).toBe("proposal_user_turn_missing");
    expect(capability.listTasks()).toHaveLength(0);

    await call(capability, params("commit_scheduled_task_change", { proposeId: proposed.details.proposeId }), oneReply);
    expect(capability.listTasks()[0].permissionMode).toBe("full_access");
  });
});

describe("说法六：一句否决（「算了不要了」）", () => {
  it("否决不写任何东西，再把话说下去同一张票就作废", async () => {
    const capability = await makeCapability();
    const proposed = await call(capability, createCall());

    const afterRejection = await call(
      capability,
      params("commit_scheduled_task_change", { proposeId: proposed.details.proposeId }),
      twoReplies,
    );

    expect(afterRejection.details.error).toBe("proposal_user_turn_stale");
    expect(afterRejection.text).toContain("propose");
    expect(capability.listTasks()).toHaveLength(0);
  });

  it("否决之后重新提一个新的改变，库里也只出现最终那一个任务", async () => {
    const capability = await makeCapability();
    const first = await call(capability, createCall());
    expect(capability.listTasks()).toHaveLength(0);

    now = REPLY_AT + 2000;
    const second = await call(capability, createCall({ cron: "30 20 * * *" }), twoReplies);
    const committed = await call(
      capability,
      params("commit_scheduled_task_change", { proposeId: second.details.proposeId }),
      { sessionId: "s1", userMessageTimestamps: [...twoReplies.userMessageTimestamps, now + 60_000] },
    );

    expect(first.details.proposeId).not.toBe(second.details.proposeId);
    expect(committed.details.error).toBeUndefined();
    const tasks = capability.listTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0].cron).toBe("30 20 * * *");
  });
});
