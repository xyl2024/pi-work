import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";

let root: string;
let seq = 0;

const WRITE_PROJECT_ASK: SandboxPolicy = { mode: "workspace-write", approval: "ask" };
const FULL_ACCESS_NEVER: SandboxPolicy = { mode: "full-access", approval: "never" };

function resetGlobals(): void {
  const g = globalThis as Record<string, unknown>;
  delete g.__piSubagentsDb;
  delete g.__piSchedulerDb;
  delete g.__piSchedulerMigrated;
  delete g.__piSessions;
  delete g.__piSessionSandboxPoliciesCache;
}

function useStores(): void {
  resetGlobals();
  seq += 1;
  root = mkdtempSync(join(tmpdir(), `pi-work-permission-visibility-${seq}-`));
  process.env.PI_WORK_SUBAGENTS_DB = join(root, "subagents.db");
  process.env.PI_WORK_SCHEDULER_DB = join(root, "scheduler.db");
  process.env.PI_WORK_DATA_DIR = join(root, "data");
}

beforeEach(() => {
  useStores();
});

afterEach(() => {
  resetGlobals();
  rmSync(root, { recursive: true, force: true });
});

afterAll(() => {
  resetGlobals();
  delete process.env.PI_WORK_SUBAGENTS_DB;
  delete process.env.PI_WORK_SCHEDULER_DB;
  delete process.env.PI_WORK_DATA_DIR;
});

describe("session sandbox visibility", () => {
  it("reads a foreground session's policy from the sidecar", async () => {
    const { writeSessionSandboxPolicy } = await import("@/lib/server/session-sandbox-policy");
    const { resolveSessionSandboxPolicy, sessionSandboxFields } = await import(
      "@/lib/server/session-permission-visibility"
    );

    writeSessionSandboxPolicy("foreground-full", FULL_ACCESS_NEVER);

    expect(resolveSessionSandboxPolicy("foreground-full")).toEqual({
      policy: FULL_ACCESS_NEVER,
      background: false,
    });
    expect(sessionSandboxFields(resolveSessionSandboxPolicy("foreground-full"))).toEqual({
      sandboxPolicy: FULL_ACCESS_NEVER,
    });
  });

  it("leaves the default policy out of the session payload", async () => {
    const { resolveSessionSandboxPolicy, sessionSandboxFields } = await import(
      "@/lib/server/session-permission-visibility"
    );

    expect(resolveSessionSandboxPolicy("plain-session")).toEqual({
      policy: WRITE_PROJECT_ASK,
      background: false,
    });
    expect(sessionSandboxFields(resolveSessionSandboxPolicy("plain-session"))).toEqual({});
  });

  it("prefers the live wrapper's runtime policy over any stored source", async () => {
    const { AgentSessionWrapper } = await import("@/lib/server/rpc-manager");
    const { getRegistry } = await import("@/lib/server/session-registry");
    const { resolveSessionSandboxPolicy } = await import(
      "@/lib/server/session-permission-visibility"
    );
    const inner = {
      sessionId: "live-background",
      sessionFile: undefined,
      isStreaming: false,
      isCompacting: false,
      systemPrompt: "",
      model: undefined,
      agent: { state: { messages: [] } },
      sessionManager: { getSessionName: () => null },
      getContextUsage: () => undefined,
    } as unknown as import("@/lib/server/pi-types").AgentSessionLike;
    getRegistry().set(
      "live-background",
      new AgentSessionWrapper(inner, "scheduled", null, WRITE_PROJECT_ASK, { background: true }),
    );

    expect(resolveSessionSandboxPolicy("live-background")).toEqual({
      policy: WRITE_PROJECT_ASK,
      background: true,
    });
  });

  it("maps a subagent task's legacy snapshot onto a policy", async () => {
    const { createSubagentTask, markSubagentRunning } = await import("@/lib/server/subagent-store");
    const { resolveSessionSandboxPolicy, sessionSandboxFields } = await import(
      "@/lib/server/session-permission-visibility"
    );

    const task = createSubagentTask({
      taskId: "0001",
      parentSessionId: "parent-session",
      subagentName: "codebase_explorer",
      description: "explore",
      prompt: "look around",
      configSnapshot: JSON.stringify({ permissionMode: "full_access" }),
    });
    markSubagentRunning("parent-session", task.taskId, "child-session");

    expect(resolveSessionSandboxPolicy("child-session")).toEqual({
      policy: FULL_ACCESS_NEVER,
      background: true,
    });
    expect(sessionSandboxFields(resolveSessionSandboxPolicy("child-session"))).toEqual({
      sandboxPolicy: FULL_ACCESS_NEVER,
      background: true,
    });
  });

  it("reads a legacy subagent snapshot without a mode as write-project and asking", async () => {
    const { createSubagentTask, markSubagentRunning } = await import("@/lib/server/subagent-store");
    const { resolveSessionSandboxPolicy } = await import(
      "@/lib/server/session-permission-visibility"
    );

    const task = createSubagentTask({
      taskId: "0001",
      parentSessionId: "parent-session",
      subagentName: "codebase_explorer",
      description: "explore",
      prompt: "look around",
      configSnapshot: JSON.stringify({ subagentName: "codebase_explorer" }),
    });
    markSubagentRunning("parent-session", task.taskId, "legacy-child");

    expect(resolveSessionSandboxPolicy("legacy-child")).toEqual({
      policy: WRITE_PROJECT_ASK,
      background: true,
    });
  });

  it("uses the policy recorded when a scheduled run started", async () => {
    const { createTask, recordRunEnd, recordRunStart, updateTask } = await import(
      "@/lib/server/scheduler/store"
    );
    const { resolveSessionSandboxPolicy, resolveSessionSandboxPolicies, sessionSandboxFields } =
      await import("@/lib/server/session-permission-visibility");

    const task = createTask({
      name: "Nightly",
      cron: "0 9 * * *",
      cwd: root,
      prompt: "build",
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
    });
    const run = recordRunStart(task.id);
    recordRunEnd(run.id, { status: "success", sessionId: "scheduled-session" });
    updateTask({ id: task.id, sandboxPolicy: { mode: "full-access", approval: "never" } });

    expect(resolveSessionSandboxPolicy("scheduled-session")).toEqual({
      policy: WRITE_PROJECT_ASK,
      background: true,
    });
    expect(resolveSessionSandboxPolicies(["scheduled-session"])).toEqual({
      "scheduled-session": { policy: WRITE_PROJECT_ASK, background: true },
    });
    expect(sessionSandboxFields(resolveSessionSandboxPolicy("scheduled-session"))).toEqual({
      background: true,
    });
  });

  it("reports an old run without a recorded policy as write-project and asking", async () => {
    const { createTask, recordRunEnd, recordRunStart } = await import(
      "@/lib/server/scheduler/store"
    );
    const { getSchedulerDb } = await import("@/lib/server/scheduler/db");
    const { resolveSessionSandboxPolicy } = await import(
      "@/lib/server/session-permission-visibility"
    );

    const task = createTask({
      name: "Nightly",
      cron: "0 9 * * *",
      cwd: root,
      prompt: "build",
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });
    const run = recordRunStart(task.id);
    recordRunEnd(run.id, { status: "success", sessionId: "legacy-run" });
    getSchedulerDb()
      .prepare("UPDATE task_runs SET permission_mode = NULL, sandbox_policy = NULL WHERE id = ?")
      .run(run.id);

    expect(resolveSessionSandboxPolicy("legacy-run")).toEqual({
      policy: WRITE_PROJECT_ASK,
      background: true,
    });
  });

  it("resolves multiple subagent snapshots to the latest task in both single and batch paths", async () => {
    const { createSubagentTask, markSubagentRunning } = await import("@/lib/server/subagent-store");
    const { resolveSessionSandboxPolicy, resolveSessionSandboxPolicies } = await import(
      "@/lib/server/session-permission-visibility"
    );

    const older = createSubagentTask({
      taskId: "0001",
      parentSessionId: "parent-session",
      subagentName: "codebase_explorer",
      description: "explore",
      prompt: "look around",
      configSnapshot: JSON.stringify({ permissionMode: "auto_deny" }),
    });
    markSubagentRunning("parent-session", older.taskId, "shared-child");
    const newer = createSubagentTask({
      taskId: "0002",
      parentSessionId: "parent-session",
      subagentName: "codebase_explorer",
      description: "explore again",
      prompt: "look around again",
      configSnapshot: JSON.stringify({ permissionMode: "full_access" }),
    });
    markSubagentRunning("parent-session", newer.taskId, "shared-child");

    expect(resolveSessionSandboxPolicy("shared-child")).toEqual({
      policy: FULL_ACCESS_NEVER,
      background: true,
    });
    expect(resolveSessionSandboxPolicies(["shared-child"])).toEqual({
      "shared-child": { policy: FULL_ACCESS_NEVER, background: true },
    });
  });

  it("resolves many sessions at once with the same precedence", async () => {
    const { writeSessionSandboxPolicy } = await import("@/lib/server/session-sandbox-policy");
    const { createTask, recordRunEnd, recordRunStart } = await import(
      "@/lib/server/scheduler/store"
    );
    const { resolveSessionSandboxPolicies } = await import(
      "@/lib/server/session-permission-visibility"
    );

    writeSessionSandboxPolicy("foreground-full", FULL_ACCESS_NEVER);
    const task = createTask({
      name: "Nightly",
      cron: "0 9 * * *",
      cwd: root,
      prompt: "build",
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });
    const run = recordRunStart(task.id);
    recordRunEnd(run.id, { status: "success", sessionId: "scheduled-full" });

    expect(
      resolveSessionSandboxPolicies(["foreground-full", "scheduled-full", "plain-session"]),
    ).toEqual({
      "foreground-full": { policy: FULL_ACCESS_NEVER, background: false },
      "scheduled-full": { policy: FULL_ACCESS_NEVER, background: true },
      "plain-session": { policy: WRITE_PROJECT_ASK, background: false },
    });
  });
});
