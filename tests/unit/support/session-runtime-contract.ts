import { describe, expect, it } from "vitest";
import type { ContextUsage } from "@/lib/shared/session-runtime-state";
import type { SessionEvent, SessionEventMessage } from "@/lib/shared/session-events";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type { ToolInfo } from "@/lib/shared/types";
import type { GateOutcome, PermissionGateRequest } from "@/lib/server/interaction-gates";
import type { AskUserQuestion } from "@/lib/shared/ask-user-questions-tool-types";
import type { SubagentTaskConfigSnapshot } from "@/lib/shared/subagent";
import { getBackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readSessionSandboxPolicy } from "@/lib/server/session-sandbox-policy";
import { createSubagentTaskManager, setSubagentTaskManagerForTests } from "@/lib/server/subagent-tasks";
import { createChildSessionFactory, createFakeTimers, createScriptedRunner } from "./subagent-runtime";

export interface SessionRuntimeProbeOptions {
  tools?: ToolInfo[];
  activeToolNames?: string[];
}

export interface SessionRuntimeProbe {
  runtime: SessionRuntime;
  push(event: SessionEvent): void;
  setContextUsage(usage: ContextUsage | undefined): void;
  actions(): string[];
  activeToolNames(): string[];
  openPermissionGate(request: PermissionGateRequest): Promise<GateOutcome>;
  askQuestion(toolCallId: string, questions: AskUserQuestion[]): void;
}

export type SessionRuntimeContractFactory = (
  options?: SessionRuntimeProbeOptions,
) => SessionRuntimeProbe | Promise<SessionRuntimeProbe>;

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
    kind: "escalation",
    command: "make -C /opt/toolchain",
    targetMode: "full-access",
    justification: "the toolchain lives outside the project",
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
    sandboxPolicy: { mode: "full-access", approval: "never" },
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

async function settle(done: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50 && !done(); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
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

export function runSessionRuntimeContractTests(name: string, factory: SessionRuntimeContractFactory): void {
  const take = async (options?: SessionRuntimeProbeOptions): Promise<SessionRuntimeProbe> => await factory(options);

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
      await expect(runtime.send({ type: "not_a_command" })).rejects.toThrow("Unsupported command: not_a_command");
    });

    it("returns the command result unchanged", async () => {
      const { runtime } = await take();
      expect(await runtime.send({ type: "get_tools" })).toEqual([
        { name: "bash", description: "run a command", active: true, exposure: "model-only", parameters: {} },
        { name: "read", description: "read a file", active: true, exposure: "model-only", parameters: {} },
      ]);
    });

    it("runs prompt injection actions through the same session command channel", async () => {
      const { runtime } = await take();
      expect(
        await runtime.send({
          type: "prompt_injection",
          action: "register",
          id: "note",
          text: "note text",
          scope: "request",
          source: "ui",
        }),
      ).toMatchObject({ ok: true, action: "register", id: "note", scope: "request" });
      expect(await runtime.send({ type: "prompt_injection", action: "list" })).toMatchObject({
        ok: true,
        action: "list",
        entries: [{ id: "note", scope: "request" }],
      });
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

    it("renames the session it wraps and settles once the name is written", async () => {
      const { runtime, actions } = await take();
      await expect(runtime.rename("重试与退避")).resolves.toBeUndefined();
      expect(actions()).toContain("session_info:重试与退避");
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

    it("carries an escalation gate from the request to the decision", async () => {
      const probe = await take();
      const received: SessionEvent[] = [];
      probe.runtime.onEvent((event) => received.push(event));
      const outcome = probe.openPermissionGate(gateRequest("call-1"));
      const request = {
        type: "permission_request",
        toolCallId: "call-1",
        command: "make -C /opt/toolchain",
        targetMode: "full-access",
        justification: "the toolchain lives outside the project",
      };
      expect(received).toEqual([request]);
      expect(probe.runtime.snapshotPendingGates()).toEqual([request]);

      await expect(
        probe.runtime.send({ type: "permission_decision", toolCallId: "call-1", decision: "rejected" }),
      ).resolves.toEqual({ resolved: true });
      await expect(outcome).resolves.toEqual({ decision: "deny", reason: "Denied by user" });
      expect(probe.runtime.snapshotPendingGates()).toEqual([]);
    });

    it("posts a question as a card without holding the runtime open", async () => {
      const probe = await take();
      const received: SessionEvent[] = [];
      probe.runtime.onEvent((event) => received.push(event));

      probe.askQuestion("ask-1", [QUESTION, SECOND_QUESTION]);

      expect(received).toEqual([
        {
          type: "ask_user_questions_request",
          toolCallId: "ask-1",
          questions: [QUESTION, SECOND_QUESTION],
          ts: expect.any(Number),
        },
      ]);
      expect(probe.runtime.snapshotPendingGates()).toEqual([]);
    });

    it("turns a submitted answer into an ordinary user message", async () => {
      const probe = await take();
      probe.askQuestion("ask-1", [QUESTION]);

      await expect(
        probe.runtime.send({
          type: "ask_user_questions_answer",
          toolCallId: "ask-1",
          answers: [{ questionIndex: 0, selectedLabels: ["Ship it"], otherText: null }],
        }),
      ).resolves.toEqual({ ok: true });

      const prompt = probe.actions().find((action) => action.startsWith("prompt:"));
      expect(prompt).toContain("Ship it");
      expect(prompt).toContain("Ship the release?");
    });

    it("refuses a second answer for the same question", async () => {
      const probe = await take();
      probe.askQuestion("ask-1", [QUESTION]);
      await probe.runtime.send({
        type: "ask_user_questions_answer",
        toolCallId: "ask-1",
        answers: [{ questionIndex: 0, selectedLabels: ["Ship it"], otherText: null }],
      });

      await expect(
        probe.runtime.send({
          type: "ask_user_questions_answer",
          toolCallId: "ask-1",
          answers: [{ questionIndex: 0, selectedLabels: ["Hold"], otherText: null }],
        }),
      ).rejects.toThrow(/already/i);
    });

    it("asks again for the same rule, because an approval only lasts one call", async () => {
      const probe = await take();
      const received: SessionEvent[] = [];
      probe.runtime.onEvent((event) => received.push(event));
      const first = probe.openPermissionGate(gateRequest("call-1"));
      await probe.runtime.send({ type: "permission_decision", toolCallId: "call-1", decision: "allowed_once" });
      await expect(first).resolves.toEqual({ decision: "allow", scope: "once" });

      const second = probe.openPermissionGate(gateRequest("call-2"));
      expect(received.filter((event) => event.type === "permission_request")).toHaveLength(2);
      await probe.runtime.send({ type: "permission_decision", toolCallId: "call-2", decision: "rejected" });
      await expect(second).resolves.toEqual({ decision: "deny", reason: "Denied by user" });
    });

    it("settles a decision outside the closed set as a denial", async () => {
      const probe = await take();
      const outcome = probe.openPermissionGate(gateRequest("call-1"));

      await expect(
        probe.runtime.send({ type: "permission_decision", toolCallId: "call-1", decision: "allow_once" }),
      ).resolves.toEqual({ resolved: true });

      const settled = await outcome;
      expect(settled.decision).toBe("deny");
      expect(settled.decision === "deny" && settled.reason).not.toBe("Denied by user");
      expect(probe.runtime.snapshotPendingGates()).toEqual([]);
    });

    it("denies the permissions that were still waiting when they are invalidated", async () => {
      const probe = await take();
      const outcome = probe.openPermissionGate(gateRequest("call-1"));
      expect(probe.runtime.snapshotPendingGates()).toHaveLength(1);

      probe.runtime.gates.invalidatePermissions();
      await expect(outcome).resolves.toMatchObject({ decision: "deny" });
      await probe.runtime.send({ type: "get_state" });
      expect(probe.runtime.snapshotPendingGates()).toEqual([]);
    });

    it("keeps a pending permission open until the runtime settles it", async () => {
      const probe = await take();
      const outcome = probe.openPermissionGate(gateRequest("call-late"));
      expect(probe.runtime.snapshotPendingGates()).toHaveLength(1);

      probe.runtime.gates.invalidatePermissions();
      await expect(outcome).resolves.toMatchObject({ decision: "deny" });
    });

    it("denies the gates of a destroyed runtime instead of leaving them waiting", async () => {
      const probe = await take();
      const outcome = probe.openPermissionGate(gateRequest("call-9"));
      expect(probe.runtime.snapshotPendingGates()).toHaveLength(1);

      probe.runtime.destroy();
      await expect(outcome).resolves.toMatchObject({ decision: "deny" });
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

    it("switches the model and keeps reporting the new one", async () => {
      const { runtime } = await take();
      await expect(runtime.send({ type: "set_model", provider: "provider-2", modelId: "model-2" })).resolves.toEqual({
        id: "model-2",
        provider: "provider-2",
      });
      expect(runtime.model).toEqual({ id: "model-2", provider: "provider-2" });
      const state = (await runtime.send({ type: "get_state" })) as { model?: unknown };
      expect(state.model).toEqual({ id: "model-2", provider: "provider-2" });
    });

    it("refuses a model it does not have", async () => {
      const { runtime } = await take();
      await expect(runtime.send({ type: "set_model", provider: "provider-9", modelId: "model-9" })).rejects.toThrow(
        "Model not found: provider-9/model-9",
      );
    });

    it("applies the thinking level that a later state query reports", async () => {
      const { runtime } = await take();
      await expect(runtime.send({ type: "set_thinking_level", level: "high" })).resolves.toBeNull();
      const state = (await runtime.send({ type: "get_state" })) as { thinkingLevel?: unknown };
      expect(state.thinkingLevel).toBe("high");
    });

    it("applies a new tool selection to the session tools", async () => {
      const { runtime } = await take();
      await expect(runtime.send({ type: "set_tools", toolNames: ["bash"] })).resolves.toBeNull();
      expect(runtime.toolSelection).toEqual(["bash"]);
      const tools = (await runtime.send({ type: "get_tools" })) as Array<{ name: string; active: boolean }>;
      expect(tools.map((tool) => [tool.name, tool.active])).toEqual([
        ["bash", true],
        ["read", false],
      ]);
    });

    it("does not write a session-tools sidecar when the tool selection changes", async () => {
      const { runtime } = await take();
      await runtime.send({ type: "set_tools", toolNames: ["read"] });
      const sidecar = join(process.env.PI_WORK_DATA_DIR!, "session-tools", `${runtime.sessionId}.json`);
      expect(existsSync(sidecar)).toBe(false);
    });

    it("keeps an active deferred tool while recalculating the declarable tools", async () => {
      const deferred: ToolInfo = {
        name: "tool_search_loaded",
        description: "loaded on demand",
        parameters: { type: "object", properties: { note: { type: "string" } } },
        exposure: "deferred",
      };
      const probe = await take({
        tools: [
          { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
          { name: "read", description: "read a file", parameters: {}, exposure: "model-only" },
          { name: "codemode", description: "run a script", parameters: {}, exposure: "model-only" },
          deferred,
        ],
        activeToolNames: ["bash", "read", "codemode", "tool_search_loaded"],
      });

      await probe.runtime.send({ type: "set_tools", toolNames: ["bash"] });

      expect(probe.activeToolNames()).toEqual(["bash", "tool_search_loaded"]);
      const tools = (await probe.runtime.send({ type: "get_tools" })) as Array<{
        name: string;
        active: boolean;
        parameters?: unknown;
      }>;
      expect(tools.map((tool) => [tool.name, tool.active])).toEqual([
        ["bash", true],
        ["read", false],
        ["codemode", false],
        ["tool_search_loaded", true],
      ]);
      expect(tools.find((tool) => tool.name === "tool_search_loaded")?.parameters).toEqual({
        type: "object",
        properties: { note: { type: "string" } },
      });
    });

    it("keeps an active codemode-exposure tool across a sandbox mode change", async () => {
      const probe = await take({
        tools: [
          { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
          { name: "lazy_worker", description: "runs scripts", parameters: {}, exposure: "codemode" },
        ],
        activeToolNames: ["bash", "lazy_worker"],
      });

      await probe.runtime.send({ type: "set_sandbox_mode", mode: "full-access" });

      expect(probe.activeToolNames()).toEqual(["bash", "lazy_worker"]);
    });

    it("keeps an active deferred tool across a tree jump", async () => {
      const probe = await take({
        tools: [
          { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
          { name: "read", description: "read a file", parameters: {}, exposure: "model-only" },
          { name: "tool_search_loaded", description: "loaded on demand", parameters: {}, exposure: "deferred" },
        ],
        activeToolNames: ["bash", "read", "tool_search_loaded"],
      });
      await probe.runtime.send({ type: "set_tools", toolNames: ["read"] });

      await probe.runtime.send({ type: "navigate_tree", targetId: "entry-1" });

      expect(probe.activeToolNames()).toEqual(["read", "tool_search_loaded"]);
    });

    it("leaves the active tools untouched by on-demand tools that were never loaded", async () => {
      const probe = await take({
        tools: [
          { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
          { name: "read", description: "read a file", parameters: {}, exposure: "model-only" },
          { name: "tool_search_loaded", description: "loaded on demand", parameters: {}, exposure: "deferred" },
        ],
        activeToolNames: ["bash", "read"],
      });

      await probe.runtime.send({ type: "set_tools", toolNames: ["bash"] });

      expect(probe.activeToolNames()).toEqual(["bash"]);
    });

    it("drops an active tool whose exposure is hidden", async () => {
      const probe = await take({
        tools: [
          { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
          { name: "secret", description: "hidden", parameters: {}, exposure: "hidden" },
        ],
        activeToolNames: ["bash", "secret"],
      });

      await probe.runtime.send({ type: "set_tools", toolNames: "all" });

      expect(probe.activeToolNames()).toEqual(["bash"]);
    });

    it("declares only the always-on tools under all, even when another tool is direct", async () => {
      const probe = await take({
        tools: [
          { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
          { name: "read", description: "read a file", parameters: {}, exposure: "model-only" },
          { name: "mcp__gh__get", description: "extension tool", parameters: {}, exposure: "direct" },
        ],
        activeToolNames: ["bash", "read", "mcp__gh__get"],
      });

      await probe.runtime.send({ type: "set_tools", toolNames: "all" });

      expect(probe.activeToolNames()).toEqual(["bash", "read"]);
    });

    it("narrows the execution config selection to the always-on list and keeps loaded on-demand tools", async () => {
      const probe = await take({
        tools: [
          { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
          { name: "read", description: "read a file", parameters: {}, exposure: "model-only" },
          { name: "codemode", description: "run a script", parameters: {}, exposure: "model-only" },
          { name: "mcp__notes__create", description: "create a note", parameters: {}, exposure: "deferred" },
        ],
        activeToolNames: ["bash", "read", "codemode", "mcp__notes__create"],
      });

      await probe.runtime.send({ type: "set_tools", toolNames: ["read", "mcp__notes__create"] });

      expect(probe.activeToolNames()).toEqual(["read", "mcp__notes__create"]);
    });

    it("switches the sandbox mode, announces it and persists it", async () => {
      const { runtime } = await take();
      const received: SessionEvent[] = [];
      runtime.onEvent((event) => received.push(event));
      await expect(runtime.send({ type: "set_sandbox_mode", mode: "full-access" })).resolves.toEqual({
        policy: { mode: "full-access", approval: "ask" },
      });
      expect(runtime.sandboxPolicy.mode).toBe("full-access");
      expect(received).toContainEqual({
        type: "sandbox_policy_changed",
        policy: { mode: "full-access", approval: "ask" },
      });
      expect(readSessionSandboxPolicy(runtime.sessionId).mode).toBe("full-access");
    });

    it("refuses a sandbox mode it does not know", async () => {
      const { runtime } = await take();
      await expect(runtime.send({ type: "set_sandbox_mode", mode: "yolo" })).rejects.toThrow(
        "Unknown sandbox mode: yolo",
      );
    });

    it("compacts the conversation on demand", async () => {
      const { runtime } = await take();
      await expect(runtime.send({ type: "compact" })).resolves.toEqual({
        summary: "summary",
        firstKeptEntryId: "entry-1",
        tokensBefore: 10,
        estimatedTokensAfter: 5,
      });
    });

    it("refuses to compact while a turn is running", async () => {
      const { runtime, push } = await take();
      push(agentStart());
      await expect(runtime.send({ type: "compact" })).rejects.toThrow("Agent is busy");
    });

    it("jumps to another point of the conversation tree", async () => {
      const { runtime, actions } = await take();
      await expect(runtime.send({ type: "navigate_tree", targetId: "entry-2" })).resolves.toEqual({
        cancelled: false,
      });
      expect(actions()).toContain("navigate_tree:entry-2");
    });

    it("asks for a summary when the jump is meant to summarize", async () => {
      const { runtime, actions } = await take();
      await runtime.send({ type: "navigate_tree", targetId: "entry-3", summarize: true });
      expect(actions()).toContain("navigate_tree:entry-3:summary");
    });

    it("reads and writes the auto retry switch", async () => {
      const { runtime } = await take();
      const before = (await runtime.send({ type: "get_state" })) as { autoRetryEnabled?: unknown };
      expect(before.autoRetryEnabled).toBe(true);
      await expect(runtime.send({ type: "set_auto_retry", enabled: false })).resolves.toEqual({
        enabled: false,
      });
      const after = (await runtime.send({ type: "get_state" })) as { autoRetryEnabled?: unknown };
      expect(after.autoRetryEnabled).toBe(false);
    });

    it("pushes the conversation tree to its subscribers on demand", async () => {
      const { runtime } = await take();
      const received: SessionEvent[] = [];
      runtime.onEvent((event) => received.push(event));
      runtime.emitTreeUpdate();
      await settle(() => received.length > 0);
      expect(received).toEqual([{ type: "session_tree_update", tree: [], leafId: null }]);
    });

    it("keeps a waiting gate open across a sandbox mode change, with no approval carried over", async () => {
      const probe = await take();
      const first = probe.openPermissionGate(gateRequest("call-1"));
      await probe.runtime.send({ type: "permission_decision", toolCallId: "call-1", decision: "allowed_once" });
      await expect(first).resolves.toEqual({ decision: "allow", scope: "once" });

      const pending = probe.openPermissionGate(gateRequest("call-2"));
      await probe.runtime.send({ type: "set_sandbox_mode", mode: "full-access" });
      await Promise.resolve();
      expect(probe.runtime.snapshotPendingGates()).toHaveLength(1);

      await probe.runtime.send({ type: "permission_decision", toolCallId: "call-2", decision: "rejected" });
      await expect(pending).resolves.toEqual({ decision: "deny", reason: "Denied by user" });
    });
  });
}
