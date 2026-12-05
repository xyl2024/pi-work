import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createSandbox } from "./sandbox";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import { readSessionName } from "@/lib/server/session-names";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type { SessionEvent } from "@/lib/shared/session-events";
import { createFakeAgentSession, type FakeAgentSession } from "./support/fake-agent-session";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const llm = vi.hoisted(() => ({ directPrompt: vi.fn() }));

vi.mock("@/lib/server/llm-direct", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/llm-direct")>();
  return { ...actual, directPrompt: llm.directPrompt };
});

const timestamp = "2026-01-02T03:04:05.000Z";

interface HostedSession {
  runtime: SessionRuntime;
  fake: FakeAgentSession;
}

async function hostedSession(sessionId: string): Promise<HostedSession> {
  const fake = createFakeAgentSession({ sessionId });
  const wrapper = new AgentSessionWrapper(fake.inner, "user", "/tmp/project");
  wrapper.start();

  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    openSession: async () => ({ runtime: wrapper }),
    onStop: () => {},
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });

  const runtime = createAgentHostRuntime({
    link: pair.mother,
    request: {
      sessionId,
      sessionFile: fake.inner.sessionFile ?? null,
      cwd: "/tmp/project",
      source: "user",
    },
  });
  await runtime.ready();
  return { runtime, fake };
}

function writeCompletedTurn(agentDir: string, sessionId: string): void {
  const dir = path.join(agentDir, "sessions", "--tmp-project--");
  mkdirSync(dir, { recursive: true });
  const lines = [
    JSON.stringify({ type: "session", version: 3, id: sessionId, timestamp, cwd: "/tmp/project" }),
    JSON.stringify({
      type: "message",
      id: "u1",
      parentId: null,
      timestamp,
      message: { role: "user", content: [{ type: "text", text: "给这个接口加上重试" }], timestamp: 0 },
    }),
    JSON.stringify({
      type: "message",
      id: "a2",
      parentId: "u1",
      timestamp,
      message: {
        role: "assistant",
        content: [{ type: "text", text: "重试已经加上，默认三次" }],
        model: "test-model",
        provider: "test-provider",
        stopReason: "stop",
      },
    }),
  ];
  writeFileSync(path.join(dir, `${sessionId}.jsonl`), `${lines.join("\n")}\n`, "utf8");
}

async function settle(done: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100 && !done(); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("turn hooks across the process boundary", () => {
  it("mirrors a rename the session announces into the name sidecar", async () => {
    createSandbox("pi-work-agent-host-hooks-");
    const { fake } = await hostedSession("hook-session-1");

    fake.push({ type: "session_info_changed", name: "重试与退避" });
    expect(readSessionName("hook-session-1")?.name).toBe("重试与退避");

    fake.push({ type: "session_info_changed", name: undefined });
    expect(readSessionName("hook-session-1")).toBeNull();
  });

  it("generates and pushes a suggestion once the turn has settled", async () => {
    const { agentDir } = createSandbox("pi-work-agent-host-hooks-");
    writeCompletedTurn(agentDir, "hook-session-2");
    llm.directPrompt.mockReset();
    llm.directPrompt.mockResolvedValue("那退避策略呢？");

    const { runtime, fake } = await hostedSession("hook-session-2");
    const received: SessionEvent[] = [];
    runtime.onEvent((event) => received.push(event));

    fake.push({ type: "agent_start" });
    fake.push({ type: "agent_settled" });
    await settle(() => received.some((event) => event.type === "suggested_prompt"));

    expect(received.find((event) => event.type === "suggested_prompt")).toMatchObject({
      leafId: "a2",
      suggestion: "那退避策略呢？",
    });
  });

  it("lets a failed suggestion leave the finished turn untouched", async () => {
    const { agentDir } = createSandbox("pi-work-agent-host-hooks-");
    writeCompletedTurn(agentDir, "hook-session-3");
    llm.directPrompt.mockReset();
    llm.directPrompt.mockRejectedValue(new Error("the provider is unreachable"));

    const { runtime, fake } = await hostedSession("hook-session-3");
    const received: SessionEvent[] = [];
    runtime.onEvent((event) => received.push(event));

    fake.push({ type: "agent_start" });
    fake.push({ type: "agent_settled" });
    await settle(() => received.some((event) => event.type === "agent_settled"));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(received.filter((event) => event.type === "agent_settled")).toHaveLength(1);
    expect(received.some((event) => event.type === "suggested_prompt")).toBe(false);
  });
});
