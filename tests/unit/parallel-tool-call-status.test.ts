import { describe, expect, it } from "vitest";
import {
  createSessionRuntimeState,
  liveToolResultsOf,
  type SessionRuntimeState,
} from "@/lib/shared/session-runtime-state";
import { reduceSessionEvent, type SessionEvent } from "@/lib/shared/session-events";
import { indexToolResults } from "@/lib/shared/chat-timeline";
import { describeToolCall } from "@/lib/shared/tool-call-display";
import type { AgentMessage, ToolResultMessage } from "@/lib/shared/types";

const t = (key: string) => key;

function assistantWithToolCalls(
  calls: { id: string; toolName: string; input: Record<string, unknown> }[],
): AgentMessage {
  return {
    role: "assistant",
    content: calls.map((call) => ({
      type: "toolCall" as const,
      toolCallId: call.id,
      toolName: call.toolName,
      input: call.input,
    })),
    model: "m",
    provider: "p",
    timestamp: 1,
  } as unknown as AgentMessage;
}

function toolResultsFor(state: SessionRuntimeState): Map<string, ToolResultMessage> {
  const map = indexToolResults(state.messages);
  for (const [id, live] of liveToolResultsOf(state.inFlightTools, state.settledToolResults)) {
    if (!map.has(id)) map.set(id, live);
  }
  return map;
}

function statusOf(state: SessionRuntimeState, toolCallId: string): string {
  const block = state.messages
    .flatMap((message) => (message.role === "assistant" ? message.content : []))
    .find((candidate) => candidate.type === "toolCall" && candidate.toolCallId === toolCallId);
  if (!block || block.type !== "toolCall") throw new Error(`no tool call ${toolCallId}`);
  return describeToolCall(block, toolResultsFor(state).get(toolCallId), { t }).status;
}

function reduceAll(state: SessionRuntimeState, events: SessionEvent[]): SessionRuntimeState {
  return events.reduce((current, event) => reduceSessionEvent(current, event).state, state);
}

describe("parallel tool calls: a finished call stops spinning while its siblings run", () => {
  it("shows the first finished bash as success while the second one is still going", () => {
    const assistant = assistantWithToolCalls([
      { id: "call-1", toolName: "bash", input: { command: "sleep 10" } },
      { id: "call-2", toolName: "bash", input: { command: "sleep 20" } },
    ]);

    const state = reduceAll(createSessionRuntimeState(), [
      { type: "agent_start" },
      { type: "message_end", message: assistant as unknown as Record<string, unknown> },
      { type: "tool_execution_start", toolCallId: "call-1", toolName: "bash", args: { command: "sleep 10" } },
      { type: "tool_execution_start", toolCallId: "call-2", toolName: "bash", args: { command: "sleep 20" } },
      {
        type: "tool_execution_end",
        toolCallId: "call-1",
        toolName: "bash",
        result: { content: [{ type: "text", text: "done" }] },
        isError: false,
      },
    ]);

    expect(statusOf(state, "call-1")).toBe("success");
    expect(statusOf(state, "call-2")).toBe("running");
    expect(state.agentPhase).toEqual({
      kind: "running_tools",
      tools: [{ id: "call-2", name: "bash", args: { command: "sleep 20" } }],
    });
  });

  it("keeps a failed call red before its toolResult message arrives", () => {
    const assistant = assistantWithToolCalls([{ id: "call-1", toolName: "read", input: { path: "/repo/a.ts" } }]);

    const state = reduceAll(createSessionRuntimeState(), [
      { type: "agent_start" },
      { type: "message_end", message: assistant as unknown as Record<string, unknown> },
      { type: "tool_execution_start", toolCallId: "call-1", toolName: "read", args: { path: "/repo/a.ts" } },
      {
        type: "tool_execution_end",
        toolCallId: "call-1",
        toolName: "read",
        result: { content: [{ type: "text", text: "no such file" }] },
        isError: true,
      },
    ]);

    expect(statusOf(state, "call-1")).toBe("error");
  });

  it("holds the settled result for every tool kind, not just the shell ones", () => {
    const assistant = assistantWithToolCalls([
      { id: "sub-1", toolName: "subagent", input: { action: "wait", task_id: "task-1", wait_ms: 1000 } },
      { id: "bash-1", toolName: "bash", input: { command: "sleep 10" } },
    ]);

    const state = reduceAll(createSessionRuntimeState(), [
      { type: "agent_start" },
      { type: "message_end", message: assistant as unknown as Record<string, unknown> },
      {
        type: "tool_execution_start",
        toolCallId: "sub-1",
        toolName: "subagent",
        args: { action: "wait", task_id: "task-1", wait_ms: 1000 },
      },
      { type: "tool_execution_start", toolCallId: "bash-1", toolName: "bash", args: { command: "sleep 10" } },
      {
        type: "tool_execution_end",
        toolCallId: "sub-1",
        toolName: "subagent",
        result: { content: [{ type: "text", text: "subagent finished" }] },
        isError: false,
        durationMs: 4200,
      },
    ]);

    expect(statusOf(state, "sub-1")).toBe("success");
    expect(statusOf(state, "bash-1")).toBe("running");
    expect(toolResultsFor(state).get("sub-1")?.durationMs).toBe(4200);
  });

  it("hands the settled result over to the toolResult message and stops keeping it", () => {
    const assistant = assistantWithToolCalls([{ id: "call-1", toolName: "bash", input: { command: "ls" } }]);
    const landed = reduceAll(createSessionRuntimeState(), [
      { type: "agent_start" },
      { type: "message_end", message: assistant as unknown as Record<string, unknown> },
      { type: "tool_execution_start", toolCallId: "call-1", toolName: "bash", args: { command: "ls" } },
      {
        type: "tool_execution_end",
        toolCallId: "call-1",
        toolName: "bash",
        result: { content: [{ type: "text", text: "done" }] },
        isError: false,
      },
    ]);
    expect(landed.settledToolResults.has("call-1")).toBe(true);

    const committed = reduceSessionEvent(landed, {
      type: "message_end",
      message: {
        role: "toolResult",
        toolCallId: "call-1",
        toolName: "bash",
        content: [{ type: "text", text: "done" }],
        timestamp: 2,
      },
    }).state;

    expect(committed.settledToolResults.size).toBe(0);
    expect(statusOf(committed, "call-1")).toBe("success");
  });

  it("drops settled results that never got their message when the turn closes", () => {
    const assistant = assistantWithToolCalls([{ id: "call-1", toolName: "bash", input: { command: "ls" } }]);
    const settled = reduceAll(createSessionRuntimeState(), [
      { type: "agent_start" },
      { type: "message_end", message: assistant as unknown as Record<string, unknown> },
      { type: "tool_execution_start", toolCallId: "call-1", toolName: "bash", args: { command: "ls" } },
      {
        type: "tool_execution_end",
        toolCallId: "call-1",
        toolName: "bash",
        result: { content: [{ type: "text", text: "done" }] },
        isError: false,
      },
    ]);
    expect(settled.settledToolResults.size).toBe(1);

    const closed = reduceSessionEvent(settled, { type: "agent_settled" }).state;

    expect(closed.settledToolResults.size).toBe(0);
    expect(closed.inFlightTools.size).toBe(0);
  });
});
