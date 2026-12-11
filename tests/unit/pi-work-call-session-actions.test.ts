import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runPiWorkCall, type PiWorkCallParamsInput } from "@/lib/server/self-tools/pi-work-call";
import type { PlatformCapabilityName } from "@/lib/server/self-tools/platform-capabilities";

const savedAgentDir = process.env.PI_CODING_AGENT_DIR;
const savedDataDir = process.env.PI_WORK_DATA_DIR;
const created: string[] = [];

function sandbox(): { sessionsDir: string } {
  const root = mkdtempSync(path.join(tmpdir(), "pi-work-call-sessions-"));
  created.push(root);
  const agentDir = path.join(root, "agent");
  const sessionsDir = path.join(agentDir, "sessions", "--tmp-project--");
  mkdirSync(sessionsDir, { recursive: true });
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.PI_WORK_DATA_DIR = path.join(root, "data");
  clearCaches();
  return { sessionsDir };
}

function writeSession(
  sessionsDir: string,
  fileName: string,
  id: string,
  firstUserText: string,
  modified: string,
): void {
  const message = {
    type: "message",
    id: `${id}-m1`,
    parentId: null,
    timestamp: modified,
    message: { role: "user", timestamp: Date.parse(modified), content: [{ type: "text", text: firstUserText }] },
  };
  const header = {
    type: "session",
    version: 3,
    id,
    timestamp: "2026-01-02T03:04:05.000Z",
    cwd: "/tmp/project",
  };
  const filePath = path.join(sessionsDir, fileName);
  writeFileSync(filePath, `${JSON.stringify(header)}\n${JSON.stringify(message)}\n`, "utf8");
  const at = Date.parse(modified) / 1000;
  utimesSync(filePath, at, at);
}

function clearCaches(): void {
  const g = globalThis as Record<string, unknown>;
  for (const key of Object.keys(g)) {
    if (key.startsWith("__piSession")) delete g[key];
  }
}

function call(name: PlatformCapabilityName, args: Record<string, unknown> = {}): PiWorkCallParamsInput {
  return { action: "call", name, arguments: args };
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
  if (savedAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = savedAgentDir;
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  clearCaches();
});

describe("会话读面走 call 入口", () => {
  it("list_recent_sessions 把 limit 当能力参数收下，按最近修改排序", async () => {
    const { sessionsDir } = sandbox();
    writeSession(sessionsDir, "older.jsonl", "sess-older", "旧的对话", "2026-01-02T03:00:00.000Z");
    writeSession(sessionsDir, "newer.jsonl", "sess-newer", "新的对话", "2026-01-03T03:00:00.000Z");
    clearCaches();

    const result = await runPiWorkCall(call("list_recent_sessions", { limit: 1 }));

    expect(result.details).toEqual(expect.objectContaining({ capability: "list_recent_sessions", limit: 1, count: 1 }));
    expect((result.details as { sessions: { id: string }[] }).sessions[0].id).toBe("sess-newer");
    expect(result.content[0].text).toContain("sess-newer");
    expect(result.content[0].text).not.toContain("sess-older");
  });

  it("list_active_sessions 接受空参数对象，并说清内存里没有会话", async () => {
    sandbox();

    const result = await runPiWorkCall(call("list_active_sessions"));

    expect(result.details).toEqual({
      capability: "list_active_sessions",
      sessionIds: [],
      running: [],
      count: 0,
    });
    expect(result.content[0].text).toBe("No sessions are currently loaded in memory.");
  });

  it("get_session_info 把不存在的会话报成 not_found 而不是抛异常", async () => {
    sandbox();

    const result = await runPiWorkCall(call("get_session_info", { sessionId: "ghost-session" }));

    expect((result.details as { error?: string }).error).toBe("not_found");
    expect(result.content[0].text).toBe("Error: session not found: ghost-session");
  });

  it("多传能力不认识的字段时在 schema 这一层就被拦下", async () => {
    sandbox();

    const result = await runPiWorkCall(call("get_session_info", { sessionId: "x", limit: 5 }));

    expect((result.details as { error?: string }).error).toBe("invalid_arguments");
    expect((result.details as { unknownFields?: string[] }).unknownFields).toEqual(["limit"]);
    expect(result.isError).toBe(true);
  });
});
