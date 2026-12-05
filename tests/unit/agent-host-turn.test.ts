import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type { SessionEvent, SessionEventMessage } from "@/lib/shared/session-events";
import { createFakeAgentSession, type FakeAgentSession } from "./support/fake-agent-session";
import { createMemoryLinkPair, type AgentHostLinkPair } from "./support/agent-host-memory-link";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-agent-host-turn-"));
  process.env.PI_WORK_DATA_DIR = dir;
});

afterAll(() => {
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(dir, { recursive: true, force: true });
});

interface TurnHarness {
  runtime: SessionRuntime;
  fake: FakeAgentSession;
  pair?: AgentHostLinkPair;
}

function inProcessTurn(): TurnHarness {
  const fake = createFakeAgentSession();
  const wrapper = new AgentSessionWrapper(fake.inner, "user", dir);
  wrapper.start();
  return { runtime: wrapper, fake };
}

async function hostTurn(): Promise<TurnHarness> {
  const fake = createFakeAgentSession();
  const wrapper = new AgentSessionWrapper(fake.inner, "user", dir);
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
    request: { sessionId: "session-1", sessionFile: "/tmp/session-1.jsonl", cwd: dir, source: "user" },
  });
  await runtime.ready();
  return { runtime, fake, pair };
}

function assistantMessage(text: string): SessionEventMessage {
  return { role: "assistant", content: [{ type: "text", text }] };
}

function userMessage(text: string): SessionEventMessage {
  return { role: "user", content: [{ type: "text", text }] };
}

function oneTurn(): SessionEvent[] {
  return [
    { type: "agent_start" },
    { type: "turn_start" },
    { type: "message_start", message: userMessage("hello") },
    { type: "message_end", message: userMessage("hello") },
    { type: "message_start", message: assistantMessage("") },
    { type: "message_update", message: assistantMessage("hi") },
    { type: "message_end", message: assistantMessage("hi") },
    { type: "turn_end", message: assistantMessage("hi"), toolResults: [] },
    { type: "agent_end", messages: [assistantMessage("hi")], willRetry: false },
    { type: "agent_settled" },
  ];
}

function record(harness: TurnHarness, turn: SessionEvent[]): SessionEvent[] {
  const received: SessionEvent[] = [];
  harness.runtime.onEvent((event) => received.push(event));
  for (const event of turn) harness.fake.push(event);
  return received;
}

function turnTypes(events: SessionEvent[]): string[] {
  const turnEventTypes = new Set<string>(oneTurn().map((event) => event.type));
  return events.map((event) => event.type).filter((type) => turnEventTypes.has(type));
}

describe("a turn across the process boundary", () => {
  it("shows the browser the same event sequence as an in-process turn", async () => {
    const local = record(inProcessTurn(), oneTurn());
    const remote = record(await hostTurn(), oneTurn());

    expect(turnTypes(remote)).toEqual(turnTypes(local));
    expect(turnTypes(remote)).toEqual(oneTurn().map((event) => event.type));
  });

  it("hands the events over unchanged instead of translating them", async () => {
    const remote = record(await hostTurn(), oneTurn());
    const turnEventTypes = new Set<string>(oneTurn().map((event) => event.type));
    expect(remote.filter((event) => turnEventTypes.has(event.type))).toEqual(oneTurn());
  });

  it("ends the turn on agent_settled rather than agent_end", async () => {
    const harness = await hostTurn();
    harness.fake.push({ type: "agent_start" });
    expect(harness.runtime.isRunning()).toBe(true);

    harness.fake.push({ type: "agent_end", messages: [assistantMessage("hi")], willRetry: false });
    expect(harness.runtime.isRunning()).toBe(true);

    harness.fake.push({ type: "agent_settled" });
    expect(harness.runtime.isRunning()).toBe(false);
  });

  it("stops a turn that is already streaming", async () => {
    const harness = await hostTurn();
    await harness.runtime.send({ type: "prompt", message: "hello" });
    harness.fake.push({ type: "agent_start" });
    expect(harness.runtime.isRunning()).toBe(true);

    await harness.runtime.send({ type: "abort" });
    expect(harness.fake.actions()).toEqual(["prompt:hello", "abort"]);
  });

  it("reports a prompt that never made it through as a prompt_failed event", async () => {
    const harness = await hostTurn();
    const failures: SessionEvent[] = [];
    harness.runtime.onEvent((event) => {
      if (event.type === "prompt_failed") failures.push(event);
    });
    harness.fake.inner.prompt = async () => {
      throw new Error("the provider is unreachable");
    };
    await harness.runtime.send({ type: "prompt", message: "hello" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(failures).toEqual([{ type: "prompt_failed", error: "the provider is unreachable" }]);
  });
});
