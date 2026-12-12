import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createStatusSources } from "@/lib/server/status-stream/sources";
import { createStatusBroadcaster } from "@/lib/server/status-stream/broadcaster";
import { notifyStatus } from "@/lib/server/status-stream/events";
import { getRegistry, registerSessionRuntime } from "@/lib/server/session-registry";
import { createTask, recordRunEnd, recordRunStart } from "@/lib/server/scheduler/store";
import { recordCall } from "@/lib/server/token-audit-store";
import type { GlobalStatus, SessionStatus } from "@/lib/shared/status-stream-types";
import type { SessionRuntime } from "@/lib/shared/session-runtime";

let dir: string;
let savedDb: string | undefined;
let savedTokenDb: string | undefined;
let savedChannelsDb: string | undefined;
let savedAgentDir: string | undefined;

function clearSessionIndexGlobals(): void {
  const globals = globalThis as Record<string, unknown>;
  for (const key of Object.keys(globals)) {
    if (key.startsWith("__piSession")) delete globals[key];
  }
}

function resetSchedulerGlobals(): void {
  const globals = globalThis as { __piSchedulerDb?: { close: () => void }; __piSchedulerMigrated?: boolean };
  globals.__piSchedulerDb?.close();
  delete globals.__piSchedulerDb;
  delete globals.__piSchedulerMigrated;
}

function resetChannelsGlobals(): void {
  const globals = globalThis as { __piChannelsDb?: { close: () => void } };
  globals.__piChannelsDb?.close();
  delete globals.__piChannelsDb;
}

function resetTokenAuditGlobals(): void {
  const globals = globalThis as { __piTokenAuditDb?: { close: () => void } };
  globals.__piTokenAuditDb?.close();
  delete globals.__piTokenAuditDb;
}

beforeEach(() => {
  savedDb = process.env.PI_WORK_SCHEDULER_DB;
  savedTokenDb = process.env.PI_WORK_TOKEN_AUDIT_DB;
  savedChannelsDb = process.env.PI_WORK_CHANNELS_DB;
  savedAgentDir = process.env.PI_CODING_AGENT_DIR;
  dir = mkdtempSync(join(tmpdir(), "status-stream-sources-"));
  const agentDir = join(dir, "agent");
  mkdirSync(agentDir, { recursive: true });
  process.env.PI_CODING_AGENT_DIR = agentDir;
  clearSessionIndexGlobals();
  resetSchedulerGlobals();
  resetTokenAuditGlobals();
  resetChannelsGlobals();
  process.env.PI_WORK_SCHEDULER_DB = join(dir, "scheduler.db");
  process.env.PI_WORK_TOKEN_AUDIT_DB = join(dir, "token-audit.db");
  process.env.PI_WORK_CHANNELS_DB = join(dir, "channels.db");
});

afterEach(() => {
  getRegistry().clear();
  delete globalThis.__piSessions;
  resetSchedulerGlobals();
  resetTokenAuditGlobals();
  resetChannelsGlobals();
  if (savedChannelsDb === undefined) delete process.env.PI_WORK_CHANNELS_DB;
  else process.env.PI_WORK_CHANNELS_DB = savedChannelsDb;
  if (savedDb === undefined) delete process.env.PI_WORK_SCHEDULER_DB;
  else process.env.PI_WORK_SCHEDULER_DB = savedDb;
  if (savedTokenDb === undefined) delete process.env.PI_WORK_TOKEN_AUDIT_DB;
  else process.env.PI_WORK_TOKEN_AUDIT_DB = savedTokenDb;
  if (savedAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = savedAgentDir;
  clearSessionIndexGlobals();
  rmSync(dir, { recursive: true, force: true });
  vi.useRealTimers();
});

function newTask(): string {
  return createTask({ name: "nightly", cron: "0 3 * * *", cwd: dir, prompt: "run" }).id;
}

async function snapshotOf(source: ReturnType<ReturnType<typeof createStatusSources>>): Promise<GlobalStatus> {
  return (await source.snapshot()) as GlobalStatus;
}

function fakeRuntime(running: boolean): SessionRuntime {
  return { isRunning: () => running, destroy: () => {} } as unknown as SessionRuntime;
}

describe("status sources", () => {
  it("serves every topic the merge has filled in", () => {
    const factory = createStatusSources();

    for (const topic of ["global", "session", "cwd:/work"] as const) {
      expect(factory(topic).snapshot).toBeTypeOf("function");
    }
  });

  it("reports the scheduler of the current process as the global snapshot", async () => {
    const factory = createStatusSources();
    const source = factory("global");
    const taskId = newTask();
    const run = recordRunStart(taskId);

    expect((await snapshotOf(source)).scheduler.running).toBe(1);

    recordRunEnd(run.id, { status: "error" });

    const status = await snapshotOf(source);
    expect(status.scheduler.running).toBe(0);
    expect(status.scheduler.finished).toEqual([{ status: "error", endedAt: expect.any(Number) }]);
  });

  it("leaves the run history empty while the scheduler database does not exist", async () => {
    rmSync(join(dir, "scheduler.db"), { force: true });
    resetSchedulerGlobals();
    const source = createStatusSources()("global");

    expect(await snapshotOf(source)).toEqual({
      scheduler: { running: 0, finished: [] },
      today: { tokens: 0, cost: 0 },
      channels: { connected: 0, live: [] },
    });
  });

  it("reports today's tokens and cost from the token audit database", async () => {
    const source = createStatusSources()("global");

    recordCall({
      ts: Date.now(),
      sessionId: "session-1",
      messageId: "message-1",
      source: "user",
      provider: "test-provider",
      modelId: "test-model",
      api: "test-api",
      inputTokens: 100,
      outputTokens: 50,
      cacheReadTokens: 300,
      cacheWriteTokens: 20,
      costInput: 0.1,
      costOutput: 0.2,
      costRead: 0.3,
      costWrite: 0.4,
      costTotal: 1,
      durationMs: 10,
      error: null,
    });

    expect((await snapshotOf(source)).today).toEqual({ tokens: 470, cost: 1 });
  });

  it("fires the change signal once when a run starts or ends", async () => {
    const source = createStatusSources({ globalSignalWindowMs: 5 })("global");
    const onChange = vi.fn();
    const stop = source.subscribe(onChange);
    const taskId = newTask();

    const run = recordRunStart(taskId);
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

    recordRunEnd(run.id, { status: "success" });
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));

    stop();
    notifyStatus("global");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onChange).toHaveBeenCalledTimes(2);
    source.dispose();
  });

  it("coalesces a burst of change signals into one refresh", async () => {
    const source = createStatusSources({ globalSignalWindowMs: 20 })("global");
    const onChange = vi.fn();
    const stop = source.subscribe(onChange);

    notifyStatus("global");
    notifyStatus("global");
    notifyStatus("global");
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(onChange).toHaveBeenCalledTimes(1);

    stop();
    source.dispose();
  });

  it("re-reads the global snapshot on the fallback cadence while subscribed", async () => {
    const source = createStatusSources({ fallbackPollMs: 10 })("global");
    const onChange = vi.fn();
    const stop = source.subscribe(onChange);

    await vi.waitFor(() => expect(onChange.mock.calls.length).toBeGreaterThan(1));

    stop();
    const settled = onChange.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(onChange.mock.calls.length).toBe(settled);
    source.dispose();
  });

  it("pushes the running sessions as a snapshot first, then again on every registry change", async () => {
    const broadcaster = createStatusBroadcaster(createStatusSources());
    const frames: SessionStatus[] = [];
    const stop = broadcaster.subscribe(["session"], (frame) => {
      if (frame.type === "session") frames.push(frame.status);
    });

    await vi.waitFor(() => expect(frames).toEqual([{ sessions: [], active: [] }]), { timeout: 10_000 });

    registerSessionRuntime("alpha", fakeRuntime(true));

    await vi.waitFor(() => expect(frames).toHaveLength(2), { timeout: 10_000 });
    expect(frames[1].active).toEqual([{ id: "alpha", title: "alpha", cwd: "" }]);

    stop();
  });
});
