import { describe, expect, it, vi } from "vitest";
import { createHostSessionOpener } from "@/lib/server/agent-host/session-open";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type { AgentHostOpenSessionRequest } from "@/lib/shared/agent-host-protocol";

function stubRuntime(sessionId: string): SessionRuntime {
  return {
    sessionId,
    sessionFile: `/sessions/${sessionId}.jsonl`,
    gates: { invalidatePermissions: () => {} },
    toolSelection: "all",
    sandboxPolicy: { mode: "workspace-write", approval: "ask" },
    executionOwnership: "session",
    isBackgroundSession: false,
    model: null,
    source: "subagent",
    isAlive: () => true,
    isRunning: () => true,
    isCompacting: () => false,
    getContextUsage: () => undefined,
    effectiveSystemPrompt: () => "prompt",
    lastAssistantMessage: () => null,
    appendSessionInfo: () => {},
    appendCustomEntry: () => {},
    rename: async () => {},
    backgroundWork: async () => ({ runningJobs: 0, unfinishedSubagentTasks: 0 }),
    setToolSelection: () => {},
    emitSuggestion: () => {},
    emitTreeUpdate: () => {},
    onEvent: () => () => {},
    onDestroy: () => () => {},
    snapshotPendingGates: () => [],
    send: async () => null,
    destroy: () => {},
  };
}

function request(sessionId: string, overrides: Partial<AgentHostOpenSessionRequest> = {}): AgentHostOpenSessionRequest {
  return { sessionId, sessionFile: `/sessions/${sessionId}.jsonl`, cwd: "/work", ...overrides };
}

function deps() {
  return {
    ensureAuditDatabases: vi.fn(),
    openSubagentChildSession: vi.fn(),
    startRpcSession: vi.fn(),
  };
}

describe("opening a session inside the agent host", () => {
  it("reopens a subagent child session with its recorded config instead of the plain starter", async () => {
    const mocks = deps();
    const child = stubRuntime("child");
    mocks.openSubagentChildSession.mockResolvedValue(child);
    mocks.startRpcSession.mockResolvedValue({ session: stubRuntime("child"), realSessionId: "child" });

    const opened = await createHostSessionOpener(mocks)(request("child"));

    expect(mocks.startRpcSession).not.toHaveBeenCalled();
    expect(opened.runtime).toBe(child);
    expect(opened.realSessionId).toBe("child");
  });

  it("starts an ordinary session through startRpcSession", async () => {
    const mocks = deps();
    const started = stubRuntime("plain");
    mocks.openSubagentChildSession.mockResolvedValue(null);
    mocks.startRpcSession.mockResolvedValue({ session: started, realSessionId: "plain" });

    const opened = await createHostSessionOpener(mocks)(request("plain", { source: "scheduled" }));

    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "plain",
      "/sessions/plain.jsonl",
      "/work",
      undefined,
      "scheduled",
      {},
    );
    expect(opened.runtime).toBe(started);
    expect(opened.realSessionId).toBe("plain");
  });

  it("reports the real session id the starter assigned to a brand new session", async () => {
    const mocks = deps();
    mocks.openSubagentChildSession.mockResolvedValue(null);
    mocks.startRpcSession.mockResolvedValue({ session: stubRuntime("real-42"), realSessionId: "real-42" });

    const opened = await createHostSessionOpener(mocks)(request("__subagent__parent:1", { sessionFile: null }));

    expect(mocks.startRpcSession).toHaveBeenCalledWith("__subagent__parent:1", "", "/work", undefined, "user", {});
    expect(opened.realSessionId).toBe("real-42");
  });

  it("prepares the audit databases before opening anything", async () => {
    const mocks = deps();
    mocks.openSubagentChildSession.mockResolvedValue(null);
    mocks.startRpcSession.mockResolvedValue({ session: stubRuntime("plain"), realSessionId: "plain" });

    await createHostSessionOpener(mocks)(request("plain"));

    expect(mocks.ensureAuditDatabases).toHaveBeenCalledBefore(mocks.startRpcSession);
  });
});
