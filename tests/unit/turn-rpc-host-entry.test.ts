import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createAgentHost } from "@/lib/server/agent-host/host";
import type { SessionEvent } from "@/lib/shared/session-events";
import { getRegistry } from "@/lib/server/session-registry";
import { createFakeAgentSession, type FakeAgentSession } from "./support/fake-agent-session";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const mocks = vi.hoisted(() => ({
  supervisor: { link: vi.fn(), isRunning: () => true },
}));

vi.mock("@/lib/server/agent-host/supervisor", () => ({
  getAgentHostSupervisor: () => mocks.supervisor,
}));

import { runTurnRpcSession } from "@/lib/server/turn/rpc-factory";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-turn-host-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  getRegistry().clear();
  delete process.env.PI_WORK_AGENT_IN_PROCESS;
});

function oneTurn(text: string): SessionEvent[] {
  const assistant = { role: "assistant", content: [{ type: "text", text }] };
  return [
    { type: "agent_start" },
    { type: "turn_start" },
    { type: "message_start", message: assistant },
    { type: "message_end", message: assistant },
    { type: "turn_end", message: assistant, toolResults: [] },
    { type: "agent_end", messages: [assistant], willRetry: false },
    { type: "agent_settled" },
  ];
}

function replyingSession(text: string, sessionId: string): FakeAgentSession {
  const fake = createFakeAgentSession({ sessionId });
  const inner = fake.inner as unknown as { prompt: (value: string) => Promise<void> };
  const prompt = inner.prompt.bind(inner);
  inner.prompt = async (value: string) => {
    await prompt(value);
    setTimeout(() => {
      for (const event of oneTurn(text)) fake.push(event);
    }, 0);
  };
  return fake;
}

function hostWithSession(fake: FakeAgentSession, source: "user" | "scheduled"): void {
  const wrapper = new AgentSessionWrapper(fake.inner, source, dir);
  wrapper.start();
  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    onStop: () => {},
    openSession: async () => ({ runtime: wrapper, realSessionId: wrapper.sessionId }),
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  mocks.supervisor.link.mockReturnValue(pair.mother);
}

describe("a turn started by a non-browser entry", () => {
  it("runs the turn in the host and reports the session id the host assigned", async () => {
    const fake = replyingSession("rebuilt the cache", "real-scheduled-1");
    hostWithSession(fake, "scheduled");

    const result = await runTurnRpcSession({
      cwd: dir,
      prompt: "rebuild the cache",
      toolNames: "all",
      source: "scheduled",
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      timeoutMs: 5_000,
    });

    expect(result.status).toBe("completed");
    expect(result.text).toBe("rebuilt the cache");
    expect(result.realSessionId).toBe("real-scheduled-1");
    expect(fake.prompts()).toEqual(["rebuild the cache"]);
  });

  it("records the run against the host session, not the temporary key", async () => {
    const fake = replyingSession("done", "real-channel-1");
    hostWithSession(fake, "user");
    const seen: { sessionId: string; realSessionId: string }[] = [];

    await runTurnRpcSession({
      cwd: dir,
      prompt: "hello from wechat",
      source: "user",
      session: { kind: "fresh" },
      timeoutMs: 5_000,
      onSession: (ids) => seen.push(ids),
    });

    expect(seen).toHaveLength(1);
    expect(seen[0].sessionId).toMatch(/^__turn__/);
    expect(seen[0].realSessionId).toBe("real-channel-1");
  });

  it("surfaces a failing turn as a failed run result", async () => {
    const fake = createFakeAgentSession({ sessionId: "real-failed-1" });
    const inner = fake.inner as unknown as { prompt: (value: string) => Promise<never> };
    inner.prompt = async () => {
      throw new Error("401 missing api key");
    };
    hostWithSession(fake, "scheduled");

    const result = await runTurnRpcSession({
      cwd: dir,
      prompt: "go",
      source: "scheduled",
      sandboxPolicy: { mode: "full-access", approval: "never" },
      timeoutMs: 5_000,
    });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("401 missing api key");
  });
});
