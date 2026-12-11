import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createAgentHostFrameSplitter,
  decodeAgentHostFrame,
  encodeAgentHostFrame,
  type AgentHostFrame,
} from "@/lib/shared/agent-host-protocol";
import type { SessionEvent } from "@/lib/shared/session-events";

function eventFrame(event: SessionEvent): AgentHostFrame {
  return { type: "event", sessionId: "session-1", event };
}

function splitAll(chunks: string[]): string[] {
  const lines: string[] = [];
  const splitter = createAgentHostFrameSplitter((raw) => lines.push(raw));
  for (const chunk of chunks) splitter.push(chunk);
  splitter.flush();
  return lines;
}

function roundTrip(frame: AgentHostFrame): AgentHostFrame {
  const result = decodeAgentHostFrame(encodeAgentHostFrame(frame));
  if (!result.ok) throw new Error(`decode failed: ${result.reason} ${result.detail}`);
  return result.frame;
}

describe("frame dispatch is exhaustive on both sides", () => {
  const DISPATCHERS = [
    "lib/server/agent-host/main.ts",
    "lib/server/agent-host/supervisor.ts",
    "lib/server/agent-host/runtime.ts",
    "lib/server/agent-host/mother-actions.ts",
  ];

  it.each(DISPATCHERS)("%s closes its frame switch with a never", (file) => {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    expect(source).toContain("const exhaustive: never = frame");
  });
});

describe("agent host protocol codec", () => {
  it("round-trips every frame type", () => {
    const frames: AgentHostFrame[] = [
      { type: "command", id: "1", command: { kind: "ping" } },
      {
        type: "command",
        id: "2",
        command: {
          kind: "send",
          sessionId: "s1",
          command: { type: "get_state" },
          options: { purpose: "chat" },
        },
      },
      {
        type: "command",
        id: "3",
        command: {
          kind: "open_session",
          request: { sessionId: "s1", sessionFile: "/tmp/s1.jsonl", cwd: "/tmp", source: "user" },
        },
      },
      { type: "command", id: "4", command: { kind: "close_session", sessionId: "s1" } },
      { type: "command", id: "5", command: { kind: "subscribe", sessionId: "s1" } },
      { type: "command", id: "6", command: { kind: "unsubscribe", sessionId: "s1" } },
      {
        type: "command",
        id: "6a",
        command: { kind: "action", sessionId: "s1", action: "rename_session", name: "重试与退避" },
      },
      {
        type: "command",
        id: "6b",
        command: {
          kind: "action",
          sessionId: "child-1",
          action: "subagent_manual_input",
          message: "也看一下测试",
          requestId: "r-1",
        },
      },
      {
        type: "command",
        id: "6c",
        command: {
          kind: "action",
          sessionId: "s1",
          action: "send_wechat_message",
          channelId: "channel-1",
          recipientId: "wxid_alice@im.wechat",
          text: "构建挂了",
        },
      },
      { type: "command", id: "6d", command: { kind: "query", sessionId: "s1", action: "background_jobs" } },
      { type: "response", id: "7", ok: true, result: { sessionId: "s1" } },
      { type: "response", id: "8", ok: false, error: { code: "not_implemented", message: "no" } },
      eventFrame({ type: "agent_start" }),
      { type: "host_status", status: "idle", at: 1 },
      { type: "global_status", signal: "token_audit", at: 1 },
      {
        type: "global_status",
        signal: "background_jobs",
        at: 1,
        backgroundJobs: {
          sessionId: "s1",
          cwd: "/home/xyl/p",
          jobs: [
            {
              jobId: "job-1",
              command: "npm run build",
              cwd: "/home/xyl/p",
              status: "running",
              exitCode: null,
              startedAt: 1,
              endedAt: null,
              output: "building\n",
              outputTruncated: false,
            },
          ],
        },
      },
    ];
    for (const frame of frames) {
      expect(roundTrip(frame)).toEqual(frame);
    }
  });

  it("keeps a payload that contains a single line feed intact", () => {
    const event: SessionEvent = {
      type: "tool_execution_end",
      toolCallId: "call-1",
      toolName: "bash",
      result: "line one\nline two\nline three",
      isError: false,
    };
    expect(roundTrip(eventFrame(event))).toEqual(eventFrame(event));
  });

  it("keeps U+2028 and U+2029 inside the payload instead of splitting on them", () => {
    const event: SessionEvent = {
      type: "message_update",
      message: { role: "assistant", content: "a\u2028b\u2029c" },
    };
    const encoded = encodeAgentHostFrame(eventFrame(event));
    const lines = splitAll([`${encoded}\n`]);
    expect(lines).toEqual([encoded]);
    expect(decodeAgentHostFrame(lines[0])).toEqual({ ok: true, frame: eventFrame(event) });
  });

  it("round-trips a several hundred kilobyte tool result in one frame", () => {
    const blob = "x".repeat(400 * 1024);
    const event: SessionEvent = {
      type: "tool_execution_end",
      toolCallId: "call-big",
      toolName: "read",
      result: { content: blob, note: "两个换行\n\n以及分隔符\u2028" },
      isError: false,
    };
    const encoded = encodeAgentHostFrame(eventFrame(event));
    expect(encoded.length).toBeGreaterThan(400 * 1024);
    expect(splitAll([encoded])).toEqual([encoded]);
    expect(decodeAgentHostFrame(encoded)).toEqual({ ok: true, frame: eventFrame(event) });
  });

  it("reassembles frames from chunks that split inside the payload", () => {
    const first = encodeAgentHostFrame(eventFrame({ type: "agent_start" }));
    const second = encodeAgentHostFrame({ type: "response", id: "9", ok: true, result: null });
    const stream = `${first}\n${second}\n`;
    const chunks: string[] = [];
    for (let i = 0; i < stream.length; i += 7) chunks.push(stream.slice(i, i + 7));
    expect(splitAll(chunks)).toEqual([first, second]);
  });

  it("emits the trailing residue on flush", () => {
    const frame = encodeAgentHostFrame({ type: "command", id: "10", command: { kind: "ping" } });
    expect(splitAll([frame])).toEqual([frame]);
  });

  it("ignores blank lines between frames", () => {
    expect(splitAll(["\n\n", "\n"])).toEqual([]);
  });

  it("tolerates a carriage return before the line feed", () => {
    expect(splitAll(['{"type":"host_status","status":"ready","at":0}\r\n'])).toEqual([
      '{"type":"host_status","status":"ready","at":0}',
    ]);
  });

  it("reports non-JSON frames as not_json without throwing", () => {
    expect(decodeAgentHostFrame("not json at all")).toMatchObject({ ok: false, reason: "not_json" });
  });

  it("reports truncated JSON as not_json", () => {
    const frame = encodeAgentHostFrame(eventFrame({ type: "agent_start" }));
    expect(decodeAgentHostFrame(frame.slice(0, frame.length - 3))).toMatchObject({
      ok: false,
      reason: "not_json",
    });
  });

  it("reports an unknown frame type", () => {
    expect(decodeAgentHostFrame('{"type":"telepathy","id":"1"}')).toMatchObject({
      ok: false,
      reason: "unknown_type",
    });
  });

  it("decodes a global frame that carries no session and no request id", () => {
    expect(decodeAgentHostFrame('{"type":"global_status","signal":"token_audit","at":42}')).toEqual({
      ok: true,
      frame: { type: "global_status", signal: "token_audit", at: 42 },
    });
  });

  it("reports a global frame with a signal the protocol does not know as malformed", () => {
    expect(decodeAgentHostFrame('{"type":"global_status","signal":"weather","at":1}')).toMatchObject({
      ok: false,
      reason: "malformed",
    });
    expect(decodeAgentHostFrame('{"type":"global_status","at":1}')).toMatchObject({
      ok: false,
      reason: "malformed",
    });
  });

  it("reports a job signal that carries no usable snapshot as malformed", () => {
    expect(decodeAgentHostFrame('{"type":"global_status","signal":"background_jobs","at":1}')).toMatchObject({
      ok: false,
      reason: "malformed",
    });
    expect(
      decodeAgentHostFrame(
        '{"type":"global_status","signal":"background_jobs","at":1,"backgroundJobs":{"cwd":"/p","jobs":[]}}',
      ),
    ).toMatchObject({ ok: false, reason: "malformed" });
    expect(
      decodeAgentHostFrame(
        '{"type":"global_status","signal":"background_jobs","at":1,"backgroundJobs":{"sessionId":"s1","cwd":"/p","jobs":[{"jobId":"job-1"}]}}',
      ),
    ).toMatchObject({ ok: false, reason: "malformed" });
  });

  it("reports a command frame without an id", () => {
    expect(decodeAgentHostFrame('{"type":"command","command":{"kind":"ping"}}')).toMatchObject({
      ok: false,
      reason: "missing_id",
    });
  });

  it("reports a command with an unknown kind as malformed", () => {
    expect(decodeAgentHostFrame('{"type":"command","id":"1","command":{"kind":"telepathy"}}')).toMatchObject({
      ok: false,
      reason: "malformed",
    });
  });

  it("reports a query with an unknown action as malformed", () => {
    expect(
      decodeAgentHostFrame('{"type":"command","id":"1","command":{"kind":"query","sessionId":"s1","action":"vibes"}}'),
    ).toMatchObject({ ok: false, reason: "malformed" });
  });

  it("reports a query without a session id as malformed", () => {
    expect(
      decodeAgentHostFrame('{"type":"command","id":"1","command":{"kind":"query","action":"subagent_tasks"}}'),
    ).toMatchObject({ ok: false, reason: "malformed" });
  });

  it("reports an open_session without a request as malformed", () => {
    expect(decodeAgentHostFrame('{"type":"command","id":"1","command":{"kind":"open_session"}}')).toMatchObject({
      ok: false,
      reason: "malformed",
    });
  });

  it("reports an action the protocol does not know as malformed", () => {
    expect(
      decodeAgentHostFrame(
        '{"type":"command","id":"1","command":{"kind":"action","sessionId":"s1","action":"delete_everything"}}',
      ),
    ).toMatchObject({ ok: false, reason: "malformed" });
    expect(
      decodeAgentHostFrame(
        '{"type":"command","id":"1","command":{"kind":"action","action":"rename_session","name":"x"}}',
      ),
    ).toMatchObject({ ok: false, reason: "malformed" });
  });

  it("keeps a response whose error shape is off, defaulting the code to internal", () => {
    const result = decodeAgentHostFrame('{"type":"response","id":"1","ok":false,"error":"boom"}');
    expect(result).toEqual({
      ok: true,
      frame: { type: "response", id: "1", ok: false, error: { code: "internal", message: "host reported a failure" } },
    });
  });

  it("truncates long detail so a bad frame stays loggable", () => {
    const result = decodeAgentHostFrame(`bo${"om".repeat(500)}`);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.detail.length).toBeLessThanOrEqual(121);
  });
});
