import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { createSandbox } from "./sandbox";
import { createChildSessionFactory, createFakeTimers, createScriptedRunner } from "./support/subagent-runtime";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import { getRegistry } from "@/lib/server/session-registry";
import { renameSession } from "@/lib/server/sessions/mutations";
import { cacheSessionPath } from "@/lib/server/sessions/reader";
import { readSessionName } from "@/lib/server/session-names";
import {
  completeSubagentTask,
  createSubagentTask,
  listSubagentTasksForChildSession,
} from "@/lib/server/subagent-store";
import {
  createSubagentTaskManager,
  setSubagentTaskManagerForTests,
  type SubagentTaskManager,
} from "@/lib/server/subagent-tasks";
import {
  SubagentManualInputError,
  submitManualPrompt,
  submitSubagentManualPrompt,
} from "@/lib/server/subagent-manual-input";
import type { SubagentTaskConfigSnapshot } from "@/lib/shared/subagent";
import type { AgentHostManualInput } from "@/lib/server/agent-host/host-actions";
import { createFakeAgentSession } from "./support/fake-agent-session";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";
import type { AgentHostLink } from "@/lib/server/agent-host/link";
import { bindMotherLink } from "@/lib/server/agent-host/action-client";
import { installMotherActionHandlers } from "@/lib/server/agent-host/mother-actions";
import { sendWechatMessage, type ChannelActionDeps } from "@/lib/server/self-tools/channel-actions";

const timestamp = "2026-01-02T03:04:05.000Z";
const RECIPIENT = "wxid_alice@im.wechat";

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
    openSession: async () => ({ runtime: wrapper }),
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

const snapshot: SubagentTaskConfigSnapshot = {
  subagentName: "codebase_explorer",
  cwd: "/tmp/project",
  model: { provider: "p", modelId: "m-snapshot" },
  thinkingLevel: "high",
  sandboxPolicy: { mode: "workspace-write", approval: "ask" },
  tools: ["read"],
  systemPrompt: { kind: "prefix", text: "Explore only." },
  timeoutMs: 12_345,
};

function seedChildTask(parent: string, child: string): void {
  createSubagentTask({
    taskId: `subagent:seed-${child}`,
    parentSessionId: parent,
    childSessionId: child,
    subagentName: snapshot.subagentName,
    description: "seeded task",
    prompt: "first input",
    configSnapshot: JSON.stringify(snapshot),
  });
  completeSubagentTask(parent, `subagent:seed-${child}`, "seeded result");
}

function idleManager(): SubagentTaskManager {
  return createSubagentTaskManager({
    runTurn: async () => {
      throw new Error("the mother process must not run a subagent turn");
    },
  });
}

function scriptedManager(): SubagentTaskManager {
  const runner = createScriptedRunner();
  const timers = createFakeTimers();
  const child = createChildSessionFactory();
  return createSubagentTaskManager({
    runTurn: runner.runTurn,
    createChildSession: child.factory,
    timers: timers.timers,
  });
}

function hostedManualInput(hostManager: SubagentTaskManager): AgentHostLink {
  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    openSession: async () => {
      throw new Error("no session is opened in this test");
    },
    submitManualInput: (input: AgentHostManualInput) => submitSubagentManualPrompt(input, hostManager),
    onStop: () => {},
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  return pair.mother;
}

describe("manual subagent input crosses the process boundary", () => {
  afterEach(() => {
    setSubagentTaskManagerForTests(null);
  });

  it("runs the follow-up in the host instead of the mother's empty task table", async () => {
    createSandbox("pi-work-write-ownership-");
    const mother = idleManager();
    setSubagentTaskManagerForTests(mother);
    const hostManager = scriptedManager();
    const link = hostedManualInput(hostManager);
    seedChildTask("parent-1", "child-1");

    const submitted = await submitManualPrompt(
      { childSessionId: "child-1", message: "也看一下测试\n然后说改了什么" },
      { link },
    );

    expect(submitted).toMatchObject({ origin: "manual", parentSessionId: "parent-1", deduped: false });
    expect(mother.unfinishedCount("parent-1")).toBe(0);
    expect(hostManager.unfinishedCount("parent-1")).toBe(1);
    const row = listSubagentTasksForChildSession("parent-1", "child-1").find(
      (task) => task.taskId === submitted.taskId,
    );
    expect(row?.prompt).toBe("也看一下测试\n然后说改了什么");
    expect(row?.origin).toBe("manual");
  });

  it("brings the host's refusal back with the code the caller already handles", async () => {
    createSandbox("pi-work-write-ownership-");
    setSubagentTaskManagerForTests(idleManager());
    const hostManager = scriptedManager();
    const link = hostedManualInput(hostManager);
    seedChildTask("parent-2", "child-2");

    await submitManualPrompt({ childSessionId: "child-2", message: "first" }, { link });
    const busy = submitManualPrompt({ childSessionId: "child-2", message: "second" }, { link });

    await expect(busy).rejects.toBeInstanceOf(SubagentManualInputError);
    await expect(busy).rejects.toMatchObject({ code: "busy" });
  });

  it("keeps working in this process when no agent host is running", async () => {
    createSandbox("pi-work-write-ownership-");
    const mother = scriptedManager();
    setSubagentTaskManagerForTests(mother);
    seedChildTask("parent-3", "child-3");

    const submitted = await submitManualPrompt({ childSessionId: "child-3", message: "本地也能用" });

    expect(submitted.origin).toBe("manual");
    expect(mother.unfinishedCount("parent-3")).toBe(1);
  });
});

describe("the WeChat self tool sends from the mother process", () => {
  afterEach(() => {
    bindMotherLink(null);
  });

  function channelDeps(overrides: Partial<ChannelActionDeps> = {}) {
    const sendText = vi.fn(async () => ({ ret: 0 }));
    const recordSent = vi.fn();
    const markExpired = vi.fn();
    const deps: ChannelActionDeps = {
      listChannels: () => [],
      getChannel: (id) => ({
        id,
        name: "我的微信",
        provider: "wechat",
        status: "connected",
        workspaceId: null,
        modelProvider: null,
        modelId: null,
        thinkingLevel: null,
        toolNames: "all",
        sandboxPolicy: { mode: "workspace-write", approval: "never" },
        currentSessionId: null,
        syncBuf: "",
        accountId: "bot-1",
        userId: "bot-user",
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
      loadAccount: () => ({
        baseUrl: "https://wechat.test",
        token: "tok",
        accountId: "bot-1",
        savedAt: timestamp,
      }),
      listRecipients: () => [],
      listActivitySenders: () => [],
      sendText,
      newClientId: () => "client-1",
      recordSent,
      markExpired,
      ...overrides,
    };
    return { deps, sendText, recordSent, markExpired };
  }

  function hostedChannels(deps: ChannelActionDeps): () => void {
    const pair = createMemoryLinkPair();
    installMotherActionHandlers(pair.mother, { channels: deps });
    return bindMotherLink(pair.host);
  }

  it("delivers through the credentials the mother holds, not the host's own", async () => {
    const { deps, sendText, recordSent } = channelDeps();
    const unbind = hostedChannels(deps);

    const result = await sendWechatMessage(
      { channelId: "channel-1", recipientId: RECIPIENT, text: "构建挂了，看一眼" },
      undefined,
      "session-wechat-1",
    );

    expect(sendText).toHaveBeenCalledWith({
      baseUrl: "https://wechat.test",
      token: "tok",
      to: RECIPIENT,
      text: "构建挂了，看一眼",
      clientId: "client-1",
    });
    expect(recordSent).toHaveBeenCalledWith("channel-1", RECIPIENT, "构建挂了，看一眼");
    expect(result.details).toMatchObject({ capability: "send_wechat_message", sent: true });
    expect(result.content[0].text).toContain(`Sent to ${RECIPIENT}`);
    unbind();
  });

  it("keeps the failure handling in the mother: an expired token still marks the channel", async () => {
    const { deps, markExpired } = channelDeps({ sendText: async () => ({ ret: 401, errmsg: "token expired" }) });
    const unbind = hostedChannels(deps);

    const result = await sendWechatMessage(
      { channelId: "channel-1", recipientId: RECIPIENT, text: "hi" },
      undefined,
      "session-wechat-2",
    );

    expect(result.details).toMatchObject({ error: "send_failed", sent: false });
    expect(markExpired).toHaveBeenCalledWith("channel-1");
    unbind();
  });
});
