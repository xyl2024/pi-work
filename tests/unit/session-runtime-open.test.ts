import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { getRegistry } from "@/lib/server/session-registry";
import type { AgentHostLink } from "@/lib/server/agent-host/link";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type { AgentHostOpenSessionRequest } from "@/lib/shared/agent-host-protocol";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const mocks = vi.hoisted(() => ({
  startRpcSession: vi.fn(),
  resolveSessionPath: vi.fn(),
  openSubagentChildSession: vi.fn(),
  resolveSessionSandboxPolicy: vi.fn(),
  readSessionHeader: vi.fn(),
  getChannel: vi.fn(),
  readModelCatalog: vi.fn(),
  supervisor: { link: vi.fn() },
}));

vi.mock("@/lib/server/rpc-manager", () => ({
  startRpcSession: mocks.startRpcSession,
}));

vi.mock("@/lib/server/sessions/paths", () => ({
  resolveSessionPath: mocks.resolveSessionPath,
}));

vi.mock("@/lib/server/sessions/header", () => ({
  readSessionHeader: mocks.readSessionHeader,
}));

vi.mock("@/lib/server/subagent-tasks", () => ({
  openSubagentChildSession: mocks.openSubagentChildSession,
}));

vi.mock("@/lib/server/agent-host/supervisor", () => ({
  getAgentHostSupervisor: () => mocks.supervisor,
}));

vi.mock("@/lib/server/session-permission-visibility", () => ({
  resolveSessionSandboxPolicy: mocks.resolveSessionSandboxPolicy,
}));

vi.mock("@/lib/server/channels", () => ({
  getChannel: mocks.getChannel,
}));

vi.mock("@/lib/server/execution-catalog", () => ({
  readModelCatalog: mocks.readModelCatalog,
}));

import { openSessionForRuntime, startSessionRuntime } from "@/lib/server/session-runtime-open";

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
    source: "user",
    isAlive: () => true,
    isRunning: () => false,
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

function wireHostLink(): { link: AgentHostLink; opened: string[]; requests: AgentHostOpenSessionRequest[] } {
  const opened: string[] = [];
  const requests: AgentHostOpenSessionRequest[] = [];
  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    onStop: () => {},
    openSession: async (request) => {
      opened.push(request.sessionId);
      requests.push(request);
      return { runtime: stubRuntime(request.sessionId) };
    },
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  return { link: pair.mother, opened, requests };
}

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PI_WORK_AGENT_IN_PROCESS;
  mocks.supervisor.link.mockReset();
  getRegistry().clear();
  mocks.openSubagentChildSession.mockResolvedValue(null);
  mocks.resolveSessionPath.mockResolvedValue("/sessions/child.jsonl");
  mocks.readSessionHeader.mockReturnValue({ cwd: "/work" });
  mocks.resolveSessionSandboxPolicy.mockReturnValue({
    policy: { mode: "workspace-write", approval: "ask" },
    background: false,
  });
  mocks.startRpcSession.mockResolvedValue({ session: { source: "user" } });
  mocks.getChannel.mockReturnValue(null);
  mocks.readModelCatalog.mockResolvedValue({
    catalog: {
      available: [{ provider: "anthropic", id: "claude-sonnet", name: "Claude Sonnet" }],
      thinkingLevels: { "anthropic:claude-sonnet": ["low", "medium", "high"] },
      defaultModel: { provider: "anthropic", modelId: "claude-sonnet" },
    },
    error: null,
  });
});

describe("opening a session for runtime in process", () => {
  beforeEach(() => {
    process.env.PI_WORK_AGENT_IN_PROCESS = "1";
  });

  it("returns a live session without reopening anything", async () => {
    const live = stubRuntime("live");
    getRegistry().set("live", live);

    await expect(openSessionForRuntime("live")).resolves.toBe(live);
    expect(mocks.openSubagentChildSession).not.toHaveBeenCalled();
    expect(mocks.startRpcSession).not.toHaveBeenCalled();
  });

  it("reopens a subagent child before resolving a generic session file", async () => {
    const child = { isAlive: () => true, source: "subagent" };
    mocks.openSubagentChildSession.mockResolvedValue(child);

    await expect(openSessionForRuntime("child")).resolves.toBe(child);
    expect(mocks.resolveSessionPath).not.toHaveBeenCalled();
    expect(mocks.startRpcSession).not.toHaveBeenCalled();
  });

  it("starts a background session with its recorded tier", async () => {
    const started = { source: "scheduled" };
    mocks.resolveSessionSandboxPolicy.mockReturnValue({
      policy: { mode: "full-access", approval: "never" },
      background: true,
    });
    mocks.startRpcSession.mockResolvedValue({ session: started });

    await expect(openSessionForRuntime("scheduled")).resolves.toBe(started);
    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "scheduled",
      "/sessions/child.jsonl",
      "/work",
      undefined,
      "scheduled",
      { sandboxPolicy: { mode: "full-access", approval: "never" } },
    );
  });

  it("starts a foreground session without a background tier", async () => {
    await openSessionForRuntime("foreground");
    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "foreground",
      "/sessions/child.jsonl",
      "/work",
      undefined,
      "user",
      { sandboxPolicy: { mode: "workspace-write", approval: "ask" } },
    );
  });

  it("opens an assistant session as an ordinary session by default", async () => {
    await openSessionForRuntime("assistant");

    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "assistant",
      "/sessions/child.jsonl",
      "/work",
      undefined,
      "user",
      { sandboxPolicy: { mode: "workspace-write", approval: "ask" } },
    );
  });

  it("keeps the assistant runtime when the assistant page asks for it", async () => {
    await openSessionForRuntime("assistant", { assistant: true });

    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "assistant",
      "/sessions/child.jsonl",
      "/work",
      undefined,
      "user",
      { sandboxPolicy: { mode: "workspace-write", approval: "ask" }, assistant: true },
    );
  });

  it("reopens a channel session as caller-owned and never reads its sidecars", async () => {
    mocks.readSessionHeader.mockReturnValue({ cwd: "/work", source: "channel" });

    await openSessionForRuntime("channel-1");

    expect(mocks.resolveSessionSandboxPolicy).not.toHaveBeenCalled();
    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "channel-1",
      "/sessions/child.jsonl",
      "/work",
      "all",
      "channel",
      { executionOwnership: "caller", sandboxPolicy: { mode: "workspace-write", approval: "never" } },
    );
  });

  it("reopens a channel session with the channel's tools and sandbox", async () => {
    mocks.readSessionHeader.mockReturnValue({ cwd: "/work", source: "channel", channelId: "chan-1" });
    mocks.getChannel.mockReturnValue({
      id: "chan-1",
      workspaceId: "/work/channel",
      modelProvider: "anthropic",
      modelId: "claude-sonnet",
      thinkingLevel: "high",
      toolNames: ["bash", "read"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });

    await openSessionForRuntime("channel-1");

    expect(mocks.getChannel).toHaveBeenCalledWith("chan-1");
    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "channel-1",
      "/sessions/child.jsonl",
      "/work",
      ["bash", "read"],
      "channel",
      {
        executionOwnership: "caller",
        sandboxPolicy: { mode: "full-access", approval: "never" },
        model: { provider: "anthropic", modelId: "claude-sonnet" },
        thinkingLevel: "high",
      },
    );
  });

  it("falls back to the channel defaults when the channel is gone", async () => {
    mocks.readSessionHeader.mockReturnValue({ cwd: "/work", source: "channel", channelId: "chan-1" });

    await openSessionForRuntime("channel-1");

    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "channel-1",
      "/sessions/child.jsonl",
      "/work",
      "all",
      "channel",
      { executionOwnership: "caller", sandboxPolicy: { mode: "workspace-write", approval: "never" } },
    );
  });

  it("drops a channel model that the catalog no longer offers", async () => {
    mocks.readSessionHeader.mockReturnValue({ cwd: "/work", source: "channel", channelId: "chan-1" });
    mocks.getChannel.mockReturnValue({
      id: "chan-1",
      workspaceId: "/work/channel",
      modelProvider: "openai",
      modelId: "gone-model",
      thinkingLevel: "high",
      toolNames: "all",
      sandboxPolicy: { mode: "workspace-write", approval: "never" },
    });

    await openSessionForRuntime("channel-1");

    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "channel-1",
      "/sessions/child.jsonl",
      "/work",
      "all",
      "channel",
      {
        executionOwnership: "caller",
        sandboxPolicy: { mode: "workspace-write", approval: "never" },
        thinkingLevel: "high",
      },
    );
  });

  it("returns null when no session file exists", async () => {
    mocks.resolveSessionPath.mockResolvedValue(null);
    await expect(openSessionForRuntime("missing")).resolves.toBeNull();
    expect(mocks.startRpcSession).not.toHaveBeenCalled();
  });
});

describe("opening a session for runtime in the agent host", () => {
  it("uses a live session from the registry without reaching for the host", async () => {
    const live = stubRuntime("live");
    getRegistry().set("live", live);

    await expect(openSessionForRuntime("live")).resolves.toBe(live);
    expect(mocks.supervisor.link).not.toHaveBeenCalled();
  });

  it("asks the host to open the session and registers the runtime", async () => {
    const wired = wireHostLink();
    mocks.supervisor.link.mockReturnValue(wired.link);

    const runtime = await openSessionForRuntime("hosted");

    expect(wired.opened).toEqual(["hosted"]);
    expect(runtime?.sessionId).toBe("hosted");
    expect(getRegistry().get("hosted")).toBe(runtime);
    expect(mocks.startRpcSession).not.toHaveBeenCalled();
  });

  it("hands the resolved file, cwd and source to the host", async () => {
    const wired = wireHostLink();
    mocks.supervisor.link.mockReturnValue(wired.link);

    await openSessionForRuntime("hosted", { assistant: true });

    expect(wired.requests).toEqual([
      {
        sessionId: "hosted",
        sessionFile: "/sessions/child.jsonl",
        cwd: "/work",
        source: "user",
        options: { sandboxPolicy: { mode: "workspace-write", approval: "ask" }, assistant: true },
      },
    ]);
  });

  it("asks the host for a subagent child session instead of reopening it here", async () => {
    const wired = wireHostLink();
    mocks.supervisor.link.mockReturnValue(wired.link);
    mocks.openSubagentChildSession.mockResolvedValue({ isAlive: () => true, source: "subagent" });

    const runtime = await openSessionForRuntime("child");

    expect(mocks.openSubagentChildSession).not.toHaveBeenCalled();
    expect(mocks.startRpcSession).not.toHaveBeenCalled();
    expect(wired.opened).toEqual(["child"]);
    expect(runtime?.sessionId).toBe("child");
  });

  it("clears the registry entry when the runtime is destroyed", async () => {
    const wired = wireHostLink();
    mocks.supervisor.link.mockReturnValue(wired.link);

    const runtime = await openSessionForRuntime("hosted");
    runtime?.destroy();

    expect(getRegistry().has("hosted")).toBe(false);
  });
});

describe("runtime mode switch", () => {
  it("defaults to the agent host", async () => {
    const { resolveAgentRuntimeMode } = await import("@/lib/server/session-runtime-open");
    expect(resolveAgentRuntimeMode({})).toBe("host");
    expect(resolveAgentRuntimeMode({ PI_WORK_AGENT_IN_PROCESS: "1" })).toBe("in-process");
    expect(resolveAgentRuntimeMode({ PI_WORK_AGENT_IN_PROCESS: "0" })).toBe("host");
  });
});

describe("starting a session runtime for an entry", () => {
  it("hands the entry's request to the host and reports the host session id", async () => {
    const wired = wireHostLink();
    mocks.supervisor.link.mockReturnValue(wired.link);

    const started = await startSessionRuntime({
      sessionId: "__turn__1",
      sessionFile: "",
      cwd: "/work",
      toolNames: "all",
      source: "scheduled",
      options: { permissionMode: "auto_deny" },
    });

    expect(wired.requests).toEqual([
      {
        sessionId: "__turn__1",
        sessionFile: null,
        cwd: "/work",
        toolNames: "all",
        source: "scheduled",
        options: { permissionMode: "auto_deny" },
      },
    ]);
    expect(started.realSessionId).toBe("__turn__1");
    expect(started.runtime.sessionId).toBe("__turn__1");
    expect(getRegistry().get("__turn__1")).toBe(started.runtime);
  });

  it("reports the real session id the host assigned to a new session", async () => {
    const pair = createMemoryLinkPair();
    const host = createAgentHost({
      link: pair.host,
      idleExitMs: 60_000,
      onStop: () => {},
      openSession: async (request) => ({
        runtime: {
          ...stubRuntime(request.sessionId),
          realSessionId: "real-42",
          sessionFile: "/sessions/real-42.jsonl",
        },
        realSessionId: "real-42",
      }),
    });
    pair.host.onFrame((frame) => {
      if (frame.type === "command") host.handleCommand(frame);
    });
    mocks.supervisor.link.mockReturnValue(pair.mother);

    const started = await startSessionRuntime({
      sessionId: "__open_api__1",
      sessionFile: "",
      cwd: "/work",
      source: "scheduled",
    });

    expect(started.realSessionId).toBe("real-42");
    expect(started.runtime.realSessionId).toBe("real-42");
    expect(started.runtime.sessionFile).toBe("/sessions/real-42.jsonl");
    expect(getRegistry().get("real-42")).toBe(started.runtime);
    expect(getRegistry().has("__open_api__1")).toBe(false);
  });

  it("starts the same unattended tier in this process when the mode is in-process", async () => {
    process.env.PI_WORK_AGENT_IN_PROCESS = "1";
    const runtime = stubRuntime("scheduled");
    mocks.startRpcSession.mockResolvedValue({ session: runtime, realSessionId: "real-7" });

    const started = await startSessionRuntime({
      sessionId: "scheduled",
      sessionFile: "/sessions/scheduled.jsonl",
      cwd: "/work",
      toolNames: "all",
      source: "scheduled",
      options: { permissionMode: "full_access" },
    });

    expect(mocks.startRpcSession).toHaveBeenCalledWith(
      "scheduled",
      "/sessions/scheduled.jsonl",
      "/work",
      "all",
      "scheduled",
      { permissionMode: "full_access" },
    );
    expect(started.realSessionId).toBe("real-7");
    expect(started.runtime).toBe(runtime);
  });
});
