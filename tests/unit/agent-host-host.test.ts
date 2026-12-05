import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createAgentHost, resolveAgentHostIdleExitMs, type AgentHostTimers } from "@/lib/server/agent-host/host";
import { createAgentHostActivityRegistry } from "@/lib/server/agent-host/activity";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type { AgentHostFrame } from "@/lib/shared/agent-host-protocol";
import { createFakeAgentSession, type FakeAgentSession } from "./support/fake-agent-session";
import { createMemoryLinkPair, type AgentHostLinkPair } from "./support/agent-host-memory-link";


let dataDir: string;

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), "pi-work-agent-host-"));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

interface ScheduledTimer {
  ms: number;
  cancelled: boolean;
  fire(): void;
}

function fakeTimers(): { timers: AgentHostTimers; scheduled: ScheduledTimer[] } {
  const scheduled: ScheduledTimer[] = [];
  const handle = (entry: ScheduledTimer): unknown => entry;
  return {
    scheduled,
    timers: {
      set(callback, ms) {
        const entry: ScheduledTimer = { ms, cancelled: false, fire: callback };
        scheduled.push(entry);
        return handle(entry);
      },
      clear(target) {
        (target as ScheduledTimer).cancelled = true;
      },
    },
  };
}

interface Harness {
  pair: AgentHostLinkPair;
  fake: FakeAgentSession;
  frames: AgentHostFrame[];
  stops: string[];
  timers: ScheduledTimer[];
  send(command: AgentHostFrame & { type: "command" }): Promise<AgentHostFrame>;
  host: ReturnType<typeof createAgentHost>;
}

function createHarness(): Harness {
  const fake = createFakeAgentSession();
  const wrapper = new AgentSessionWrapper(fake.inner, "user", dataDir);
  wrapper.start();
  const pair = createMemoryLinkPair();
  const clock = fakeTimers();
  const frames: AgentHostFrame[] = [];
  const stops: string[] = [];
  const waiting = new Map<string, (frame: AgentHostFrame) => void>();
  pair.mother.onFrame((frame) => {
    frames.push(frame);
    if (frame.type === "response") waiting.get(frame.id)?.(frame);
  });
  const host = createAgentHost({
    link: pair.host,
    openSession: async () => wrapper,
    idleExitMs: 5_000,
    timers: clock.timers,
    onStop: (reason) => stops.push(reason),
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  return {
    pair,
    fake,
    frames,
    stops,
    timers: clock.scheduled,
    host,
    send(command) {
      const id = command.id;
      return new Promise((resolve) => {
        waiting.set(id, resolve);
        pair.mother.send(command);
      });
    },
  };
}

function openRequest(): AgentHostFrame & { type: "command" } {
  return {
    type: "command",
    id: "open-1",
    command: {
      kind: "open_session",
      request: { sessionId: "session-1", sessionFile: "/tmp/session-1.jsonl", cwd: dataDir, source: "user" },
    },
  };
}

describe("agent host", () => {
  it("answers a ping with the sessions it holds", async () => {
    const harness = createHarness();
    await harness.send(openRequest());
    const response = await harness.send({ type: "command", id: "ping-1", command: { kind: "ping" } });
    expect(response).toMatchObject({ type: "response", id: "ping-1", ok: true });
    const result = (response as { result: { sessionIds: string[] } }).result;
    expect(result.sessionIds).toEqual(["session-1"]);
  });

  it("opens a session and reports a snapshot with the contract fields", async () => {
    const harness = createHarness();
    const response = await harness.send(openRequest());
    expect(response).toMatchObject({ type: "response", id: "open-1", ok: true });
    const result = (response as { result: Record<string, unknown> }).result;
    expect(result.sessionId).toBe("session-1");
    expect(result.sessionFile).toBe("/tmp/pi-work-contract/session-1.jsonl");
    expect(result.isAlive).toBe(true);
    expect(result.isRunning).toBe(false);
    expect(result.isCompacting).toBe(false);
    expect(typeof result.systemPrompt).toBe("string");
  });

  it("refuses commands the host does not own yet with an attributable error", async () => {
    const harness = createHarness();
    await harness.send(openRequest());
    const response = await harness.send({
      type: "command",
      id: "send-1",
      command: { kind: "send", sessionId: "session-1", command: { type: "set_model", provider: "p", modelId: "m" } },
    });
    expect(response).toMatchObject({
      type: "response",
      id: "send-1",
      ok: false,
      error: { code: "not_implemented" },
    });
  });

  it("drives a turn through the session it hosts", async () => {
    const harness = createHarness();
    await harness.send(openRequest());
    await harness.send({ type: "command", id: "sub-0", command: { kind: "subscribe", sessionId: "session-1" } });

    const response = await harness.send({
      type: "command",
      id: "send-2",
      command: { kind: "send", sessionId: "session-1", command: { type: "prompt", message: "hello" } },
    });
    expect(response).toMatchObject({ type: "response", id: "send-2", ok: true, result: null });
    expect(harness.fake.actions()).toEqual(["prompt:hello"]);

    harness.fake.push({ type: "agent_start" });
    harness.fake.push({ type: "agent_settled" });
    const events = harness.frames.filter((frame) => frame.type === "event");
    expect(events.map((frame) => (frame as { event: { type: string } }).event.type)).toEqual([
      "agent_start",
      "agent_settled",
    ]);
  });

  it("answers read-only commands through the session", async () => {
    const harness = createHarness();
    await harness.send(openRequest());
    const response = await harness.send({
      type: "command",
      id: "send-2",
      command: { kind: "send", sessionId: "session-1", command: { type: "get_state" } },
    });
    expect(response).toMatchObject({ type: "response", id: "send-2", ok: true });
    const state = (response as { result: { sessionId: string } }).result;
    expect(state.sessionId).toBe("session-1");
  });

  it("reports an unknown session instead of guessing", async () => {
    const harness = createHarness();
    const response = await harness.send({
      type: "command",
      id: "send-3",
      command: { kind: "send", sessionId: "missing", command: { type: "get_state" } },
    });
    expect(response).toMatchObject({ ok: false, error: { code: "unknown_session" } });
  });

  it("forwards events only to subscribed sessions", async () => {
    const harness = createHarness();
    await harness.send(openRequest());
    harness.fake.push({ type: "agent_start" });
    expect(harness.frames.filter((frame) => frame.type === "event")).toHaveLength(0);

    await harness.send({ type: "command", id: "sub-1", command: { kind: "subscribe", sessionId: "session-1" } });
    harness.fake.push({ type: "agent_start" });

    const events = harness.frames.filter((frame) => frame.type === "event");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "event",
      sessionId: "session-1",
      event: { type: "agent_start" },
      state: { isRunning: true },
    });
  });

  it("exits on its own once the last session is closed", async () => {
    const harness = createHarness();
    expect(harness.timers).toHaveLength(1);

    await harness.send(openRequest());
    expect(harness.timers[0].cancelled).toBe(true);
    expect(harness.timers).toHaveLength(1);

    await harness.send({ type: "command", id: "close-1", command: { kind: "close_session", sessionId: "session-1" } });
    const pending = harness.timers.filter((timer) => !timer.cancelled);
    expect(pending).toHaveLength(1);
    expect(pending[0].ms).toBe(5_000);
    expect(harness.frames.some((frame) => frame.type === "host_status" && frame.status === "idle")).toBe(true);

    pending[0].fire();
    expect(harness.stops).toEqual(["idle"]);
    expect(harness.frames.some((frame) => frame.type === "host_status" && frame.status === "shutdown")).toBe(true);
  });

  it("does not exit while a session is still open", async () => {
    const harness = createHarness();
    await harness.send(openRequest());
    await harness.send({ type: "command", id: "ping-2", command: { kind: "ping" } });
    expect(harness.timers.every((timer) => timer.cancelled)).toBe(true);
    expect(harness.stops).toEqual([]);
  });
});

describe("agent host idle window", () => {
  it("defaults to five minutes", () => {
    expect(resolveAgentHostIdleExitMs({})).toBe(5 * 60 * 1000);
  });

  it("reads PI_WORK_AGENT_IDLE_EXIT_MS and falls back on nonsense", () => {
    expect(resolveAgentHostIdleExitMs({ PI_WORK_AGENT_IDLE_EXIT_MS: "1500" })).toBe(1500);
    expect(resolveAgentHostIdleExitMs({ PI_WORK_AGENT_IDLE_EXIT_MS: "nope" })).toBe(5 * 60 * 1000);
    expect(resolveAgentHostIdleExitMs({ PI_WORK_AGENT_IDLE_EXIT_MS: "-3" })).toBe(5 * 60 * 1000);
    expect(resolveAgentHostIdleExitMs({ PI_WORK_AGENT_IDLE_EXIT_MS: "  " })).toBe(5 * 60 * 1000);
  });
});


describe("agent host activity sources", () => {
  function stubRuntime(source: "user" | "scheduled", isRunning: () => boolean): SessionRuntime {
    return {
      sessionId: "session-1",
      sessionFile: "/tmp/session-1.jsonl",
      gates: { clearSessionMemo: () => {}, invalidatePermissions: () => {} },
      toolSelection: "all",
      permissionMode: "auto_deny",
      isBackgroundSession: source === "scheduled",
      model: null,
      source,
      isAlive: () => true,
      isRunning,
      isCompacting: () => false,
      getContextUsage: () => undefined,
      effectiveSystemPrompt: () => "prompt",
      lastAssistantMessage: () => null,
      appendSessionInfo: () => {},
      appendCustomEntry: () => {},
      backgroundWork: async () => ({ runningJobs: 0, unfinishedSubagentTasks: 0 }),
      setToolSelection: () => {},
      applyTransientPermissionMode: () => {},
      emitSuggestion: () => {},
      emitTreeUpdate: () => {},
      onEvent: () => () => {},
      onDestroy: () => () => {},
      snapshotPendingGates: () => [],
      send: async () => null,
      destroy: () => {},
    };
  }

  async function openWith(source: "user" | "scheduled", isRunning: () => boolean) {
    const registry = createAgentHostActivityRegistry();
    const pair = createMemoryLinkPair();
    const host = createAgentHost({
      link: pair.host,
      idleExitMs: 60_000,
      onStop: () => {},
      activity: registry,
      openSession: async () => stubRuntime(source, isRunning),
    });
    pair.host.onFrame((frame) => {
      if (frame.type === "command") host.handleCommand(frame);
    });
    await new Promise<void>((resolve) => {
      pair.mother.onFrame((frame) => {
        if (frame.type === "response") resolve();
      });
      pair.mother.send({ ...openRequest(), id: "open-activity" });
    });
    return { registry, pair, host };
  }

  it("keeps the host busy while a scheduled turn is running", async () => {
    let running = true;
    const { registry } = await openWith("scheduled", () => running);

    expect(registry.snapshot().scheduled_runs).toBe(1);
    running = false;
    expect(registry.snapshot().scheduled_runs).toBe(0);
  });

  it("does not register a foreground turn as scheduled activity", async () => {
    const { registry } = await openWith("user", () => true);

    expect(registry.snapshot().scheduled_runs).toBe(0);
    expect(registry.isActive()).toBe(false);
  });
});
