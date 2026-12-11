import { describe, expect, it } from "vitest";
import { createAgentHost, resolveAgentHostIdleExitMs, type AgentHostStopReason } from "@/lib/server/agent-host/host";
import {
  AGENT_HOST_ACTIVITY_BACKGROUND_JOBS,
  AGENT_HOST_ACTIVITY_COMPACTING,
  AGENT_HOST_ACTIVITY_PENDING_GATES,
  AGENT_HOST_ACTIVITY_RUNNING_TURNS,
  AGENT_HOST_ACTIVITY_SESSIONS,
  AGENT_HOST_ACTIVITY_SUBAGENT_TASKS,
  createAgentHostActivityRegistry,
} from "@/lib/server/agent-host/activity";
import type { AgentHostFrame } from "@/lib/shared/agent-host-protocol";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const IDLE_EXIT_MS = 5_000;
const CUSTOM_SOURCE = "custom_probe";

interface StubRuntime extends SessionRuntime {
  running: boolean;
  compacting: boolean;
  pending: SessionEvent[];
  alive: boolean;
}

function stubRuntime(sessionId: string): StubRuntime {
  const destroyCallbacks = new Set<() => void>();
  const runtime = {
    sessionId,
    sessionFile: `/tmp/${sessionId}.jsonl`,
    gates: { invalidatePermissions: () => {} },
    toolSelection: "all",
    permissionMode: "confirm",
    isBackgroundSession: false,
    model: null,
    source: "user",
    running: false,
    compacting: false,
    pending: [],
    alive: true,
    isAlive: () => runtime.alive,
    isRunning: () => runtime.running,
    isCompacting: () => runtime.compacting,
    getContextUsage: () => undefined,
    effectiveSystemPrompt: () => "",
    lastAssistantMessage: () => null,
    appendSessionInfo: () => {},
    appendCustomEntry: () => {},
    backgroundWork: async () => ({ runningJobs: 0, unfinishedSubagentTasks: 0 }),
    setToolSelection: () => {},
    emitSuggestion: () => {},
    emitTreeUpdate: () => {},
    onEvent: () => () => {},
    onDestroy: (cb: () => void) => {
      destroyCallbacks.add(cb);
      return () => destroyCallbacks.delete(cb);
    },
    snapshotPendingGates: () => runtime.pending,
    send: async () => null,
    destroy: () => {
      if (!runtime.alive) return;
      runtime.alive = false;
      for (const cb of [...destroyCallbacks]) cb();
      destroyCallbacks.clear();
    },
  };
  return runtime as unknown as StubRuntime;
}

interface ScheduledTimer {
  ms: number;
  at: number;
  cancelled: boolean;
  fire(): void;
}

interface Harness {
  activity: ReturnType<typeof createAgentHostActivityRegistry>;
  counts: { jobs: number; tasks: number; customSource: number };
  runtime(): StubRuntime;
  stops: AgentHostStopReason[];
  timers: ScheduledTimer[];
  open(sessionId?: string): Promise<void>;
  close(sessionId?: string): Promise<void>;
  tick(): void;
  settle(): void;
  snapshot(): Record<string, number>;
  frames: AgentHostFrame[];
}

function createHarness(): Harness {
  const activity = createAgentHostActivityRegistry();
  const counts = { jobs: 0, tasks: 0, customSource: 0 };
  activity.register(AGENT_HOST_ACTIVITY_BACKGROUND_JOBS, () => counts.jobs);
  activity.register(AGENT_HOST_ACTIVITY_SUBAGENT_TASKS, () => counts.tasks);
  activity.register(CUSTOM_SOURCE, () => counts.customSource);

  const pair = createMemoryLinkPair();
  const timers: ScheduledTimer[] = [];
  const stops: AgentHostStopReason[] = [];
  const runtimes = new Map<string, StubRuntime>();
  const waiting = new Map<string, (frame: AgentHostFrame) => void>();
  const frames: AgentHostFrame[] = [];
  let clock = 0;

  pair.mother.onFrame((frame) => {
    frames.push(frame);
    if (frame.type === "response") waiting.get(frame.id)?.(frame);
  });

  const host = createAgentHost({
    link: pair.host,
    activity,
    idleExitMs: IDLE_EXIT_MS,
    now: () => clock,
    timers: {
      set(callback, ms) {
        const timer: ScheduledTimer = { ms, at: clock + ms, cancelled: false, fire: callback };
        timers.push(timer);
        return timer;
      },
      clear(handle) {
        (handle as ScheduledTimer).cancelled = true;
      },
    },
    openSession: async (request) => {
      const runtime = stubRuntime(request.sessionId);
      runtimes.set(request.sessionId, runtime);
      return { runtime };
    },
    onStop: (reason) => stops.push(reason),
  });

  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });

  const command = (frame: AgentHostFrame & { id: string }): Promise<void> =>
    new Promise((resolve) => {
      waiting.set(frame.id, () => resolve());
      pair.mother.send(frame);
    });

  return {
    activity,
    counts,
    stops,
    timers,
    frames,
    runtime() {
      const runtime = [...runtimes.values()].at(-1);
      if (!runtime) throw new Error("no session has been opened");
      return runtime;
    },
    open(sessionId = "session-1") {
      return command({
        type: "command",
        id: `open-${sessionId}`,
        command: {
          kind: "open_session",
          request: { sessionId, sessionFile: `/tmp/${sessionId}.jsonl`, cwd: "/tmp", source: "user" },
        },
      });
    },
    close(sessionId = "session-1") {
      return command({ type: "command", id: `close-${sessionId}`, command: { kind: "close_session", sessionId } });
    },
    tick() {
      const pending = timers.filter((candidate) => !candidate.cancelled).sort((a, b) => a.at - b.at);
      for (const timer of pending) {
        if (timer.cancelled) continue;
        clock = Math.max(clock, timer.at);
        timer.cancelled = true;
        timer.fire();
      }
    },
    snapshot() {
      return activity.snapshot();
    },
    settle() {
      for (let round = 0; round < 20 && stops.length === 0; round += 1) {
        const next = timers.filter((timer) => !timer.cancelled).sort((a, b) => a.at - b.at)[0];
        if (!next) return;
        clock = Math.max(clock, next.at);
        next.cancelled = true;
        next.fire();
      }
    },
  };
}

describe("agent host idle window configuration", () => {
  it("defaults to five minutes", () => {
    expect(resolveAgentHostIdleExitMs({})).toBe(5 * 60 * 1000);
  });

  it("falls back to the default instead of crashing on nonsense", () => {
    for (const value of ["nope", "-3", "  ", "0", "1e999"]) {
      expect(resolveAgentHostIdleExitMs({ PI_WORK_AGENT_IDLE_EXIT_MS: value })).toBe(5 * 60 * 1000);
    }
  });

  it("takes a configured window", () => {
    expect(resolveAgentHostIdleExitMs({ PI_WORK_AGENT_IDLE_EXIT_MS: "1500" })).toBe(1500);
  });
});

describe("agent host idle sources", () => {
  it("reports each of the six sources on its own", async () => {
    const harness = createHarness();
    await harness.open();
    const runtime = harness.runtime();
    runtime.running = true;
    runtime.compacting = true;
    runtime.pending = [{ type: "permission_request", toolCallId: "call-1", command: "make -C /opt/toolchain" }];
    harness.counts.jobs = 2;
    harness.counts.tasks = 1;
    harness.counts.customSource = 1;

    expect(harness.snapshot()).toEqual({
      [AGENT_HOST_ACTIVITY_SESSIONS]: 1,
      [AGENT_HOST_ACTIVITY_RUNNING_TURNS]: 1,
      [AGENT_HOST_ACTIVITY_PENDING_GATES]: 1,
      [AGENT_HOST_ACTIVITY_COMPACTING]: 1,
      [AGENT_HOST_ACTIVITY_BACKGROUND_JOBS]: 2,
      [AGENT_HOST_ACTIVITY_SUBAGENT_TASKS]: 1,
      [CUSTOM_SOURCE]: 1,
    });
  });

  it("exits only once every source has drained", async () => {
    const harness = createHarness();
    await harness.open();
    const runtime = harness.runtime();
    runtime.running = true;
    runtime.compacting = true;
    runtime.pending = [{ type: "permission_request", toolCallId: "call-1", command: "make -C /opt/toolchain" }];
    harness.counts.jobs = 1;
    harness.counts.tasks = 1;
    harness.counts.customSource = 1;

    harness.tick();
    expect(harness.stops).toEqual([]);

    await harness.close();
    harness.counts.jobs = 0;
    harness.counts.tasks = 0;
    harness.counts.customSource = 0;
    runtime.running = false;
    runtime.compacting = false;
    runtime.pending = [];

    harness.settle();
    expect(harness.stops).toEqual(["idle"]);
    expect(harness.frames.some((frame) => frame.type === "host_status" && frame.status === "idle")).toBe(true);
    expect(harness.frames.some((frame) => frame.type === "host_status" && frame.status === "shutdown")).toBe(true);
  });

  it("waits out the whole window before exiting", async () => {
    const harness = createHarness();
    harness.settle();
    expect(harness.stops).toEqual(["idle"]);
    const fired = harness.timers.filter((timer) => timer.cancelled).map((timer) => timer.ms);
    expect(Math.max(...fired)).toBeGreaterThanOrEqual(IDLE_EXIT_MS);
  });

  const cases: Array<{ source: string; hold: (harness: Harness) => Promise<void> | void }> = [
    { source: AGENT_HOST_ACTIVITY_SESSIONS, hold: (harness) => harness.open() },
    {
      source: AGENT_HOST_ACTIVITY_RUNNING_TURNS,
      hold: async (harness) => {
        await harness.open();
        harness.runtime().running = true;
      },
    },
    {
      source: AGENT_HOST_ACTIVITY_PENDING_GATES,
      hold: async (harness) => {
        await harness.open();
        harness.runtime().pending = [
          { type: "ask_user_questions_request", toolCallId: "call-1", questions: [] } as unknown as SessionEvent,
        ];
      },
    },
    {
      source: AGENT_HOST_ACTIVITY_COMPACTING,
      hold: async (harness) => {
        await harness.open();
        harness.runtime().compacting = true;
      },
    },
    {
      source: AGENT_HOST_ACTIVITY_BACKGROUND_JOBS,
      hold: (harness) => {
        harness.counts.jobs = 1;
      },
    },
    {
      source: AGENT_HOST_ACTIVITY_SUBAGENT_TASKS,
      hold: (harness) => {
        harness.counts.tasks = 1;
      },
    },
    {
      source: CUSTOM_SOURCE,
      hold: (harness) => {
        harness.counts.customSource = 1;
      },
    },
  ];

  for (const testCase of cases) {
    it(`stays busy while only ${testCase.source} is active`, async () => {
      const harness = createHarness();
      await testCase.hold(harness);
      expect(harness.snapshot()[testCase.source]).toBeGreaterThan(0);

      harness.tick();
      expect(harness.stops).toEqual([]);
    });
  }
});
