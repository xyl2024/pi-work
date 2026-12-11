import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentHost } from "@/lib/server/agent-host/host";
import type { AgentHostLink } from "@/lib/server/agent-host/link";
import type { SessionRuntime, SessionRuntimeCommand } from "@/lib/shared/session-runtime";
import type { AgentHostOpenSessionRequest } from "@/lib/shared/agent-host-protocol";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";
import { createSandbox } from "./sandbox";
import { writeConfig, readConfig } from "@/lib/server/config";

const mocks = vi.hoisted(() => ({
  supervisor: { link: vi.fn() },
}));

vi.mock("@/lib/server/agent-host/supervisor", () => ({
  getAgentHostSupervisor: () => mocks.supervisor,
}));

import { POST } from "@/app/api/agent/new/route";

interface HostedSession {
  request: AgentHostOpenSessionRequest;
  commands: SessionRuntimeCommand[];
}

function stubRuntime(sessionId: string, commands: SessionRuntimeCommand[]): SessionRuntime & { realSessionId: string } {
  return {
    sessionId,
    realSessionId: "session-from-host",
    sessionFile: "/sessions/session-from-host.jsonl",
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
    send: async (command) => {
      commands.push(command as SessionRuntimeCommand);
      return { ok: true };
    },
    destroy: () => {},
  };
}

function wireHost(): { link: AgentHostLink; sessions: HostedSession[] } {
  const sessions: HostedSession[] = [];
  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    onStop: () => {},
    openSession: async (request) => {
      const entry: HostedSession = { request, commands: [] };
      sessions.push(entry);
      return { runtime: stubRuntime(request.sessionId, entry.commands), realSessionId: "session-from-host" };
    },
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  return { link: pair.mother, sessions };
}

function newSessionRequest(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/agent/new", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  createSandbox("pi-work-agent-new-session-");
  delete process.env.PI_WORK_AGENT_IN_PROCESS;
  mocks.supervisor.link.mockReset();
});

describe("POST /api/agent/new in the agent host mode", () => {
  it("opens the session in the host and answers with the host session id", async () => {
    const wired = wireHost();
    mocks.supervisor.link.mockReturnValue(wired.link);

    const response = await POST(
      newSessionRequest({
        cwd: process.cwd(),
        type: "prompt",
        message: "你好",
      }),
    );
    const body = (await response.json()) as { success?: boolean; sessionId?: string };

    expect(response.status).toBe(200);
    expect(body.sessionId).toBe("session-from-host");
    expect(wired.sessions).toHaveLength(1);
    expect(wired.sessions[0]?.request.sessionId).toMatch(/^__new__/);
    expect(wired.sessions[0]?.request.cwd).toBe(process.cwd());
    expect(wired.sessions[0]?.commands.at(-1)).toEqual({ type: "prompt", message: "你好" });
  });

  it("forwards the first command sequence to the host in order", async () => {
    const wired = wireHost();
    mocks.supervisor.link.mockReturnValue(wired.link);

    const response = await POST(
      newSessionRequest({
        cwd: process.cwd(),
        type: "prompt",
        message: "hi",
        provider: "deepseek",
        modelId: "deepseek-chat",
        thinkingLevel: "high",
        sandboxMode: "full-access",
      }),
    );
    expect(response.status).toBe(200);

    const commands = wired.sessions[0]?.commands ?? [];
    const indexOf = (type: string): number => commands.findIndex((command) => command.type === type);
    expect(commands[indexOf("set_model")]).toEqual({
      type: "set_model",
      provider: "deepseek",
      modelId: "deepseek-chat",
    });
    expect(commands[indexOf("set_thinking_level")]).toEqual({ type: "set_thinking_level", level: "high" });
    expect(wired.sessions[0]?.request.options?.sandboxPolicy).toEqual({
      mode: "full-access",
      approval: "ask",
    });
    expect(indexOf("set_model")).toBeLessThan(indexOf("set_thinking_level"));
    expect(indexOf("set_thinking_level")).toBeLessThan(indexOf("prompt"));
  });

  it("rejects a sandbox mode that is not one of the three", async () => {
    const wired = wireHost();
    mocks.supervisor.link.mockReturnValue(wired.link);

    const response = await POST(
      newSessionRequest({
        cwd: process.cwd(),
        type: "get_state",
        sandboxMode: "yolo",
      }),
    );
    const body = (await response.json()) as { error?: string; sessionId?: string };

    expect(response.status).toBe(400);
    expect(body.error).toBe("Unknown sandbox mode: yolo");
    expect(body.sessionId).toBeUndefined();
    expect(wired.sessions).toHaveLength(0);
  });

  it("starts on the configured default policy when the draft carries no policy", async () => {
    const wired = wireHost();
    mocks.supervisor.link.mockReturnValue(wired.link);
    writeConfig({ ...readConfig(), new_session_sandbox: { mode: "read-only", approval: "never" } });

    const response = await POST(newSessionRequest({ cwd: process.cwd(), type: "get_state" }));
    expect(response.status).toBe(200);

    expect(wired.sessions[0]?.request.options?.sandboxPolicy).toEqual({
      mode: "read-only",
      approval: "never",
    });
  });

  it("lets the draft override the configured approval policy", async () => {
    const wired = wireHost();
    mocks.supervisor.link.mockReturnValue(wired.link);
    writeConfig({ ...readConfig(), new_session_sandbox: { mode: "read-only", approval: "never" } });

    const response = await POST(
      newSessionRequest({
        cwd: process.cwd(),
        type: "get_state",
        sandboxMode: "workspace-write",
        sandboxApproval: "ask",
      }),
    );
    expect(response.status).toBe(200);

    expect(wired.sessions[0]?.request.options?.sandboxPolicy).toEqual({
      mode: "workspace-write",
      approval: "ask",
    });
  });

  it("rejects an approval policy that is not one of the two", async () => {
    const wired = wireHost();
    mocks.supervisor.link.mockReturnValue(wired.link);

    const response = await POST(
      newSessionRequest({
        cwd: process.cwd(),
        type: "get_state",
        sandboxApproval: "sometimes",
      }),
    );

    expect(response.status).toBe(400);
    expect(wired.sessions).toHaveLength(0);
  });
});
