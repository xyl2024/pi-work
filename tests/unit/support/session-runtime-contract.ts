import { describe, expect, it } from "vitest";
import type { ContextUsage } from "@/lib/shared/session-runtime-state";
import type { SessionEvent, SessionEventMessage } from "@/lib/shared/session-events";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type {
  GateOutcome,
  PermissionGateRequest,
  UserInputGateRequest,
} from "@/lib/server/interaction-gates";
import type { UserInputResolution } from "@/lib/shared/ask-user-questions-tool-types";
import type { SubagentTaskConfigSnapshot } from "@/lib/shared/subagent";
import { getBackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import {
  createSubagentTaskManager,
  setSubagentTaskManagerForTests,
} from "@/lib/server/subagent-tasks";
import { createChildSessionFactory, createFakeTimers, createScriptedRunner } from "./subagent-runtime";

export interface SessionRuntimeProbe {
  runtime: SessionRuntime;
  push(event: SessionEvent): void;
  setContextUsage(usage: ContextUsage | undefined): void;
  actions(): string[];
  openPermissionGate(request: PermissionGateRequest): Promise<GateOutcome>;
  openUserInput(request: UserInputGateRequest): Promise<UserInputResolution>;
}

export type SessionRuntimeContractFactory = () => SessionRuntimeProbe | Promise<SessionRuntimeProbe>;

const USAGE_A: ContextUsage = { percent: 10, contextWindow: 1000, tokens: 100 };
const USAGE_B: ContextUsage = { percent: 20, contextWindow: 1000, tokens: 200 };

const QUESTION = {
  question: "Ship the release?",
  header: "Release",
  multiSelect: false,
  required: true,
  options: [
    { label: "Ship it", description: "release now", recommended: { reason: "fastest" } },
    { label: "Hold", description: "wait for one more day" },
  ],
};

const SECOND_QUESTION = {
  question: "Which channels get it first?",
  header: "Channels",
  multiSelect: true,
  required: false,
  options: [
    { label: "Desktop", description: "the app", recommended: { reason: "most used" } },
    { label: "H5", description: "the phone browser" },
  ],
};

function gateRequest(toolCallId: string): PermissionGateRequest {
  return {
    toolCallId,
    rule: "rm-rf",
    command: "rm -rf /",
    what: "rm -rf /",
    timeoutMs: 60_000,
  };
}

function agentStart(): SessionEvent {
  return { type: "agent_start" };
}

function agentSettled(): SessionEvent {
  return { type: "agent_settled" };
}

function userMessage(text: string): SessionEventMessage {
  return { role: "user", content: [{ type: "text", text }] };
}

function subagentConfig(): SubagentTaskConfigSnapshot {
  return {
    subagentName: "codebase_explorer",
    cwd: "/tmp/work",
    model: { provider: "provider-1", modelId: "model-1" },
    thinkingLevel: "low",
    permissionMode: "full_access",
    tools: ["read"],
    systemPrompt: { kind: "prefix", text: "Explore only." },
    timeoutMs: 60_000,
  };
}

function stalledManager() {
  return createSubagentTaskManager({
    runTurn: createScriptedRunner().runTurn,
    timers: createFakeTimers().timers,
    createChildSession: createChildSessionFactory().factory,
  });
}

function oneTurn(): SessionEvent[] {
  return [
    { type: "agent_start" },
    { type: "turn_start" },
    { type: "message_start", message: userMessage("hello") },
    { type: "message_end", message: userMessage("hello") },
    { type: "message_start", message: { role: "assistant", content: [] } },
    { type: "message_update", message: { role: "assistant", content: [{ type: "text", text: "hi" }] } },
    { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "hi" }] } },
    { type: "turn_end", message: { role: "assistant", content: [] }, toolResults: [] },
    { type: "agent_end", messages: [{ role: "assistant", content: [{ type: "text", text: "hi" }] }], willRetry: false },
    { type: "agent_settled" },
  ];
}

export function runSessionRuntimeContractTests(
  name: string,
  factory: SessionRuntimeContractFactory,
): void {
  const take = async (): Promise<SessionRuntimeProbe> => await factory();

  describe(`${name} session runtime contract`, () => {
    it("reports itself alive until it is destroyed", async () => {
      const { runtime } = await take();
      expect(runtime.isAlive()).toBe(true);
      runtime.destroy();
      expect(runtime.isAlive()).toBe(false);
    });

    it("destroys idempotently and notifies destroy listeners once", async () => {
      const { runtime } = await take();
      let destroyed = 0;
      const off = runtime.onDestroy(() => {
        destroyed += 1;
      });
      runtime.destroy();
      runtime.destroy();
      expect(destroyed).toBe(1);
      off();
      runtime.destroy();
      expect(destroyed).toBe(1);
    });

    it("stops notifying destroy listeners that unsubscribed", async () => {
      const { runtime } = await take();
      let destroyed = 0;
      const off = runtime.onDestroy(() => {
        destroyed += 1;
      });
      off();
      runtime.destroy();
      expect(destroyed).toBe(0);
    });

    it("delivers events to every subscriber and stops after unsubscribe", async () => {
      const { runtime, push } = await take();
      const first: SessionEvent[] = [];
      const second: SessionEvent[] = [];
      const off = runtime.onEvent((event) => first.push(event));
      runtime.onEvent((event) => second.push(event));
      push(agentStart());
      off();
      push(agentSettled());
      expect(first).toEqual([agentStart()]);
      expect(second).toEqual([agentStart(), agentSettled()]);
    });

    it("keeps delivering events when one subscriber throws", async () => {
      const { runtime, push } = await take();
      const received: SessionEvent[] = [];
      runtime.onEvent(() => {
        throw new Error("subscriber failed");
      });
      runtime.onEvent((event) => received.push(event));
      push(agentStart());
      expect(received).toEqual([agentStart()]);
    });

    it("stops delivering events after destroy", async () => {
      const { runtime, push } = await take();
      const received: SessionEvent[] = [];
      runtime.onEvent((event) => received.push(event));
      push(agentStart());
      runtime.destroy();
      push(agentSettled());
      expect(received).toEqual([agentStart()]);
    });

    it("stops delivering its own emissions after destroy", async () => {
      const { runtime } = await take();
      const received: SessionEvent[] = [];
      runtime.onEvent((event) => received.push(event));
      runtime.emitSuggestion({ leafId: "leaf-1", suggestion: "try this", generatedAt: 1 });
      runtime.destroy();
      runtime.emitSuggestion({ leafId: "leaf-1", suggestion: "try this", generatedAt: 2 });
      expect(received).toEqual([
        { type: "suggested_prompt", leafId: "leaf-1", suggestion: "try this", generatedAt: 1 },
      ]);
    });

    it("reflects the running state of arrived events", async () => {
      const { runtime, push } = await take();
      expect(runtime.isRunning()).toBe(false);
      push(agentStart());
      expect(runtime.isRunning()).toBe(true);
      push(agentSettled());
      expect(runtime.isRunning()).toBe(false);
    });

    it("answers the context usage from local state refreshed by events", async () => {
      const probed = await take();
      probed.setContextUsage(USAGE_A);
      probed.push(agentStart());
      expect(probed.runtime.getContextUsage()).toEqual(USAGE_A);
      probed.setContextUsage(USAGE_B);
      expect(probed.runtime.getContextUsage()).toEqual(USAGE_A);
      probed.push(agentSettled());
      expect(probed.runtime.getContextUsage()).toEqual(USAGE_B);
    });

    it("rejects unknown commands", async () => {
      const { runtime } = await take();
      await expect(runtime.send({ type: "not_a_command" })).rejects.toThrow(
        "Unsupported command: not_a_command",
      );
    });

    it("returns the command result unchanged", async () => {
      const { runtime } = await take();
      expect(await runtime.send({ type: "get_tools" })).toEqual([
        { name: "bash", description: "run a command", active: true, exposure: "model-only", parameters: {} },
        { name: "read", description: "read a file", active: true, exposure: "model-only", parameters: {} },
      ]);
    });

    it("answers the session state after a state query", async () => {
      const { runtime } = await take();
      const state = (await runtime.send({ type: "get_state" })) as {
        sessionId: string;
        isRunning: boolean;
      };
      expect(state.sessionId).toBe(runtime.sessionId);
      expect(state.isRunning).toBe(false);
    });

    it("hands the prompt to the session without waiting for the turn", async () => {
      const { runtime, actions } = await take();
      await expect(runtime.send({ type: "prompt", message: "hello" })).resolves.toBeNull();
      expect(actions()).toEqual(["prompt:hello"]);
    });

    it("stops the running turn", async () => {
      const { runtime, actions } = await take();
      await expect(runtime.send({ type: "abort" })).resolves.toBeNull();
      expect(actions()).toEqual(["abort"]);
    });

    it("queues a steer message", async () => {
      const { runtime, actions } = await take();
      await expect(runtime.send({ type: "steer", message: "this way" })).resolves.toBeNull();
      expect(actions()).toEqual(["steer:this way"]);
    });

    it("queues a follow-up message", async () => {
      const { runtime, actions } = await take();
      await expect(runtime.send({ type: "follow_up", message: "and then" })).resolves.toBeNull();
      expect(actions()).toEqual(["follow_up:and then"]);
    });

    it("appends session facts through the session it wraps", async () => {
      const { runtime, actions } = await take();
      runtime.appendSessionInfo("a name");
      runtime.appendCustomEntry("custom-type");
      await runtime.send({ type: "get_state" });
      expect(actions()).toEqual(["session_info:a name", "custom_entry:custom-type"]);
    });

    it("keeps the event order of a turn exactly as the session emitted it", async () => {
      const { runtime, push } = await take();
      const received: SessionEvent[] = [];
      runtime.onEvent((event) => received.push(event));
      const turn = oneTurn();
      for (const event of turn) push(event);
      const turnTypes = new Set<string>(turn.map((event) => event.type));
      const receivedTypes = received.map((event) => event.type).filter((type) => turnTypes.has(type));
      expect(receivedTypes).toEqual(turn.map((event) => event.type));
    });

    it("treats agent_settled as the end of a turn and agent_end as a non-terminal event", async () => {
      const { runtime, push } = await take();
      push(agentStart());
      expect(runtime.isRunning()).toBe(true);
      push({ type: "agent_end", messages: [], willRetry: false });
      expect(runtime.isRunning()).toBe(true);
      push(agentSettled());
      expect(runtime.isRunning()).toBe(false);
    });

    it("reports the tool selection it was given", async () => {
      const { runtime } = await take();
      runtime.setToolSelection(["bash"]);
      expect(runtime.toolSelection).toEqual(["bash"]);
      runtime.setToolSelection("all");
      expect(runtime.toolSelection).toBe("all");
    });

    it("has no pending gates when nothing is waiting for the user", async () => {
      const { runtime } = await take();
      expect(runtime.snapshotPendingGates()).toEqual([]);
    });

    it("reports no pending gates after destroy", async () => {
      const { runtime } = await take();
      runtime.destroy();
      expect(runtime.snapshotPendingGates()).toEqual([]);
    });

    it("carries a dangerous-command gate from the request to the decision", async () => {
      const probe = await take();
      const received: SessionEvent[] = [];
      probe.runtime.onEvent((event) => received.push(event));
      const outcome = probe.openPermissionGate(gateRequest("call-1"));
      const request = {
        type: "permission_request",
        toolCallId: "call-1",
        ruleName: "rm-rf",
        command: "rm -rf /",
      };
      expect(received).toEqual([request]);
      expect(probe.runtime.snapshotPendingGates()).toEqual([request]);

      await expect(
        probe.runtime.send({ type: "permission_decision", toolCallId: "call-1", decision: "deny" }),
      ).resolves.toEqual({ resolved: true });
      await expect(outcome).resolves.toEqual({ decision: "deny", reason: "Denied by user" });
      expect(probe.runtime.snapshotPendingGates()).toEqual([]);
    });

    it("carries an ask_user_questions gate from the request to the answers", async () => {
      const probe = await take();
      const questions = [QUESTION, SECOND_QUESTION];
      const outcome = probe.openUserInput({ toolCallId: "ask-1", questions, timeoutMs: 60_000 });
      expect(probe.runtime.snapshotPendingGates()).toEqual([
        { type: "ask_user_questions_request", toolCallId: "ask-1", questions, ts: expect.any(Number) },
      ]);

      const answers = [
        { questionIndex: 0, selectedLabels: ["Ship it"], otherText: null },
        { questionIndex: 1, selectedLabels: [], otherText: "both, honestly" },
      ];
      await expect(
        probe.runtime.send({
          type: "ask_user_questions_decision",
          toolCallId: "ask-1",
          decision: { answers },
        }),
      ).resolves.toEqual({ resolved: true });
      await expect(outcome).resolves.toEqual({ kind: "answered", answers });
      expect(probe.runtime.snapshotPendingGates()).toEqual([]);
    });

    it("keeps the user's cancel note when a question gate is cancelled", async () => {
      const probe = await take();
      const outcome = probe.openUserInput({
        toolCallId: "ask-2",
        questions: [QUESTION],
        timeoutMs: 60_000,
      });
      await probe.runtime.send({
        type: "ask_user_questions_decision",
        toolCallId: "ask-2",
        decision: { cancelled: true, message: "hold off for now" },
      });
      await expect(outcome).resolves.toEqual({ kind: "replied", message: "hold off for now" });
      expect(probe.runtime.snapshotPendingGates()).toEqual([]);
    });

    it("remembers an allow-similar rule until the session memo is cleared", async () => {
      const probe = await take();
      const received: SessionEvent[] = [];
      probe.runtime.onEvent((event) => received.push(event));
      const first = probe.openPermissionGate(gateRequest("call-1"));
      await probe.runtime.send({ type: "permission_decision", toolCallId: "call-1", decision: "allow_similar" });
      await expect(first).resolves.toEqual({ decision: "allow" });
      await expect(probe.openPermissionGate(gateRequest("call-2"))).resolves.toEqual({ decision: "allow" });
      expect(received.filter((event) => event.type === "permission_request")).toHaveLength(1);

      probe.runtime.gates.clearSessionMemo();
      const again = probe.openPermissionGate(gateRequest("call-3"));
      expect(probe.runtime.snapshotPendingGates()).toHaveLength(1);
      await probe.runtime.send({ type: "permission_decision", toolCallId: "call-3", decision: "deny" });
      await expect(again).resolves.toEqual({ decision: "deny", reason: "Denied by user" });
    });

    it("denies the permissions that were still waiting when they are invalidated", async () => {
      const probe = await take();
      const outcome = probe.openPermissionGate(gateRequest("call-1"));
      expect(probe.runtime.snapshotPendingGates()).toHaveLength(1);

      probe.runtime.gates.invalidatePermissions();
      await expect(outcome).resolves.toEqual({ decision: "deny", reason: "Denied by user" });
      await probe.runtime.send({ type: "get_state" });
      expect(probe.runtime.snapshotPendingGates()).toEqual([]);
    });

    it("denies a dangerous-command gate at its own deadline instead of waiting forever", async () => {
      const probe = await take();
      const outcome = probe.openPermissionGate({
        toolCallId: "call-late",
        rule: "rm-rf",
        command: "rm -rf /",
        what: "rm -rf /",
        timeoutMs: 10,
      });
      await expect(outcome).resolves.toEqual({ decision: "deny", reason: "Denied by user" });
    });

    it("voids the gates of a destroyed runtime instead of leaving them waiting", async () => {
      const probe = await take();
      const outcome = probe.openUserInput({ toolCallId: "ask-9", questions: [QUESTION], timeoutMs: null });
      const settled = outcome.then(
        () => "resolved",
        (reason: unknown) => String(reason),
      );
      expect(probe.runtime.snapshotPendingGates()).toHaveLength(1);

      probe.runtime.destroy();
      await expect(settled).resolves.toContain("destroyed");
      expect(probe.runtime.snapshotPendingGates()).toEqual([]);
    });

    it("counts a handed-off background job as background work", async () => {
      const { runtime } = await take();
      const jobs = getBackgroundShellJobs();
      const job = jobs.registerJob({ sessionId: runtime.sessionId, command: "sleep 60", cwd: "/tmp" });
      try {
        expect(await runtime.backgroundWork()).toEqual({ runningJobs: 1, unfinishedSubagentTasks: 0 });
        job.markExited(0);
        expect(await runtime.backgroundWork()).toEqual({ runningJobs: 0, unfinishedSubagentTasks: 0 });
      } finally {
        jobs.killSessionJobs(runtime.sessionId);
      }
    });

    it("counts an unfinished subagent task as background work", async () => {
      const { runtime } = await take();
      const manager = stalledManager();
      setSubagentTaskManagerForTests(manager);
      try {
        manager.spawn({
          parentSessionId: runtime.sessionId,
          description: "explore",
          prompt: "look around",
          config: subagentConfig(),
        });
        expect(await runtime.backgroundWork()).toEqual({ runningJobs: 0, unfinishedSubagentTasks: 1 });
      } finally {
        setSubagentTaskManagerForTests(null);
      }
      expect(await runtime.backgroundWork()).toEqual({ runningJobs: 0, unfinishedSubagentTasks: 0 });
    });

    it("stops its unfinished subagent tasks when the session is stopped", async () => {
      const { runtime } = await take();
      const manager = stalledManager();
      setSubagentTaskManagerForTests(manager);
      try {
        const task = manager.spawn({
          parentSessionId: runtime.sessionId,
          description: "explore",
          prompt: "look around",
          config: subagentConfig(),
        });
        expect(manager.get(runtime.sessionId, task.taskId)?.status).toBe("creating");
        await runtime.send({ type: "abort" });
        expect(["stopping", "cancelled"]).toContain(manager.get(runtime.sessionId, task.taskId)?.status);
      } finally {
        setSubagentTaskManagerForTests(null);
      }
    });
  });
}
