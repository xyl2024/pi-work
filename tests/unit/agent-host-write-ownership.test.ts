import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { createSandbox } from "./sandbox";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import { getRegistry } from "@/lib/server/session-registry";
import { renameSession } from "@/lib/server/sessions/mutations";
import { cacheSessionPath } from "@/lib/server/sessions/reader";
import { readSessionName } from "@/lib/server/session-names";
import { createFakeAgentSession } from "./support/fake-agent-session";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const timestamp = "2026-01-02T03:04:05.000Z";

function sessionFile(agentDir: string, sessionId: string, name?: string): string {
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
  ];
  if (name) {
    lines.push(JSON.stringify({ type: "session_info", id: "n1", parentId: "u1", timestamp, name }));
  }
  const filePath = path.join(dir, `${sessionId}.jsonl`);
  writeFileSync(filePath, `${lines.join("\n")}\n`, "utf8");
  return filePath;
}

function sessionInfoNames(filePath: string): string[] {
  return readFileSync(filePath, "utf8")
    .split("\n")
    .filter((line) => line.includes("session_info"))
    .flatMap((line) => {
      const entry = JSON.parse(line) as { type?: string; name?: unknown };
      return entry.type === "session_info" && typeof entry.name === "string" ? [entry.name] : [];
    });
}

async function hostedSession(
  sessionId: string,
  filePath: string,
): Promise<{ manager: SessionManager; close: () => void }> {
  const manager = SessionManager.open(filePath);
  const fake = createFakeAgentSession({ sessionId });
  const wrapper = new AgentSessionWrapper(
    { ...fake.inner, sessionManager: manager },
    "user",
    "/tmp/project",
  );
  wrapper.start();

  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    openSession: async () => wrapper,
    onStop: () => {},
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });

  const runtime = createAgentHostRuntime({
    link: pair.mother,
    request: { sessionId, sessionFile: filePath, cwd: "/tmp/project", source: "user" },
  });
  await runtime.ready();
  getRegistry().set(sessionId, runtime);
  return { manager, close: () => pair.close() };
}

describe("rename crosses the process boundary", () => {
  it("renames through the host so its live session view and the file agree", async () => {
    const { agentDir } = createSandbox("pi-work-write-ownership-");
    const sessionId = "rename-live-1";
    const filePath = sessionFile(agentDir, sessionId);
    cacheSessionPath(sessionId, filePath);
    const hosted = await hostedSession(sessionId, filePath);

    const result = await renameSession(sessionId, "  重试与退避  ");

    expect(result?.filePath).toBe(filePath);
    expect(hosted.manager.getSessionName()).toBe("重试与退避");
    expect(sessionInfoNames(filePath)).toEqual(["重试与退避"]);
    expect(readSessionName(sessionId)?.name).toBe("重试与退避");
    hosted.close();
  });

  it("still writes the name when no host holds the session", async () => {
    const { agentDir } = createSandbox("pi-work-write-ownership-");
    const sessionId = "rename-idle-1";
    const filePath = sessionFile(agentDir, sessionId, "旧名字");
    cacheSessionPath(sessionId, filePath);

    const result = await renameSession(sessionId, "新名字");

    expect(result?.filePath).toBe(filePath);
    expect(sessionInfoNames(filePath)).toEqual(["新名字"]);
    expect(readSessionName(sessionId)?.name).toBe("新名字");
  });
});
