import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { getRegistry } from "@/lib/server/session-registry";
import { readSubagentSessionContextUsage } from "@/lib/server/subagent-context-usage";
import type { AgentHostFrame } from "@/lib/shared/agent-host-protocol";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type { ContextUsage } from "@/lib/shared/session-runtime-state";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const supervisorMock = vi.hoisted(() => ({ isRunning: vi.fn(() => false), link: vi.fn() }));

vi.mock("@/lib/server/agent-host/supervisor", () => ({
  getAgentHostSupervisor: () => supervisorMock,
}));

const adopt = (sessionId: string, usage: ContextUsage | undefined): void => {
  getRegistry().set(sessionId, {
    sessionId,
    isAlive: () => true,
    getContextUsage: () => usage,
  } as unknown as SessionRuntime);
};

function createHost(): ReturnType<typeof createMemoryLinkPair>["mother"] {
  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    onStop: () => {},
    openSession: async () => {
      throw new Error("this test never opens a session");
    },
  });
  pair.host.onFrame((frame: AgentHostFrame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  return pair.mother;
}

afterEach(() => {
  getRegistry().clear();
  supervisorMock.isRunning.mockReturnValue(false);
  supervisorMock.link.mockReset();
});

describe("subagent context usage while the runtime lives in the host", () => {
  it("reads the live usage from the host instead of the stored file", async () => {
    adopt("child-session", { tokens: 12_000, contextWindow: 200_000, percent: 6 });
    supervisorMock.isRunning.mockReturnValue(true);
    supervisorMock.link.mockReturnValue(createHost());

    await expect(readSubagentSessionContextUsage("child-session")).resolves.toEqual({
      tokens: 12_000,
      contextWindow: 200_000,
      percent: 6,
      stale: false,
      live: true,
    });
  });

  it("reports a stale context when the host has no tokens yet", async () => {
    adopt("child-session", { tokens: null, contextWindow: 200_000, percent: null });
    supervisorMock.isRunning.mockReturnValue(true);
    supervisorMock.link.mockReturnValue(createHost());

    await expect(readSubagentSessionContextUsage("child-session")).resolves.toEqual({
      tokens: null,
      contextWindow: 200_000,
      percent: null,
      stale: true,
      live: true,
    });
  });

  it("does not start a host and falls back to the session file when none is running", async () => {
    await expect(readSubagentSessionContextUsage("no-such-child")).resolves.toBeNull();
    expect(supervisorMock.link).not.toHaveBeenCalled();
  });
});
