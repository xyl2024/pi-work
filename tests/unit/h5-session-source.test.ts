import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  H5_SESSION_IN_USE,
  createH5SessionSource,
  h5ThinkingLevelOf,
  type H5ModelCatalog,
  type H5SessionFrame,
  type H5SessionPort,
  type H5SessionSource,
} from "@/lib/client/h5-session-source";
import type { H5ChatStatus } from "@/lib/client/h5-chat-store";
import { defaultH5Config } from "@/lib/shared/h5-config";
import { deriveH5Surface, type H5Surface } from "@/lib/shared/h5-surface";
import { H5_PERMISSION_CARD_TIMEOUT_MS } from "@/lib/shared/h5-limits";
import { sessionSourceCanSend } from "@/lib/shared/session-source";
import type { AgentMessage } from "@/lib/shared/types";

const userMessage = (text: string): AgentMessage => ({ role: "user", content: text, timestamp: 1 });
const assistantMessage = (text: string): AgentMessage => ({
  role: "assistant",
  content: [{ type: "text", text }],
  model: "m",
  provider: "p",
  timestamp: 2,
});

function surface(overrides: Partial<H5Surface> = {}): H5Surface {
  return { ...deriveH5Surface(defaultH5Config()), ...overrides };
}

const CATALOG: H5ModelCatalog = {
  modelList: [
    { provider: "anthropic", modelId: "claude", name: "Claude" },
    { provider: "openai", modelId: "gpt", name: "GPT" },
  ],
  current: { provider: "anthropic", modelId: "claude" },
};

class FakeH5Port implements H5SessionPort {
  readonly streamingKey = "instance-1";
  surface = surface();
  readonly log: string[] = [];
  status_: H5ChatStatus = { running: false, phase: null, queuedFollowUps: 0, sessionId: "s1" };
  history_: { messages: AgentMessage[]; entryIds: string[]; sessionId: string | null } = {
    messages: [],
    entryIds: [],
    sessionId: "s1",
  };
  bindError: string | null = null;
  promptError: string | null = null;
  permissionResolved = true;
  private readonly frameListeners = new Set<(frame: H5SessionFrame) => void>();

  push(frame: H5SessionFrame): void {
    for (const listener of this.frameListeners) listener(frame);
  }

  history = async () => this.history_;
  status = async () => this.status_;
  models = async () => CATALOG;

  async bind(sessionId: string) {
    this.log.push(`bind:${sessionId}`);
    if (this.bindError) throw new Error(this.bindError);
    this.status_ = { ...this.status_, sessionId };
    this.history_ = { messages: [], entryIds: [], sessionId };
  }

  async createSession() {
    this.log.push("new");
    this.status_ = { ...this.status_, sessionId: "s2" };
    this.history_ = { messages: [], entryIds: [], sessionId: "s2" };
    return "s2";
  }

  async prompt(text: string) {
    this.log.push(`prompt:${text}`);
    if (this.promptError) throw new Error(this.promptError);
    this.status_ = { ...this.status_, running: true };
  }

  async abort() {
    this.log.push("abort");
  }

  async setModel(model: { provider: string; modelId: string }) {
    this.log.push(`model:${model.provider}/${model.modelId}`);
  }

  async resolvePermission(toolCallId: string, decision: string) {
    this.log.push(`permission:${toolCallId}:${decision}`);
    return this.permissionResolved;
  }

  subscribeEvents(listener: (frame: H5SessionFrame) => void) {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }
}

async function opened(port: FakeH5Port = new FakeH5Port()): Promise<{
  port: FakeH5Port;
  source: H5SessionSource;
}> {
  const source = createH5SessionSource(port);
  await source.initialize();
  return { port, source };
}

describe("h5 session source surface", () => {
  it("takes the permission dials and the thinking level from the surface", async () => {
    const port = new FakeH5Port();
    port.surface = surface({
      session: {
        sandboxPolicy: { mode: "full-access", approval: "never" },
        allowedModels: null,
        thinkingLevel: "high",
      },
    });
    const source = createH5SessionSource(port);

    await source.initialize();

    expect(source.getState().sandboxPolicy.mode).toBe("full-access");
    expect(source.getState().thinkingLevel).toBe("high");
    expect(source.getState().modelList.map((model) => model.id)).toEqual(["claude", "gpt"]);
    expect(source.getState().displayModel).toEqual({ provider: "anthropic", modelId: "claude" });
    expect(source.getState().isNew).toBe(false);
  });

  it("treats an unbound instance as a new conversation", async () => {
    const port = new FakeH5Port();
    port.status_ = { running: false, phase: null, queuedFollowUps: 0, sessionId: null };
    port.history_ = { messages: [], entryIds: [], sessionId: null };
    const source = createH5SessionSource(port);

    await source.initialize();

    expect(source.getState().isNew).toBe(true);
    expect(source.getState().sessionId).toBeNull();
  });

  it("falls back to thinking level off for a channel without one", () => {
    expect(h5ThinkingLevelOf(surface())).toBe("off");
  });

  it("shows a message the h5 page sent as coming from the web", async () => {
    const port = new FakeH5Port();
    port.history_ = {
      messages: [
        {
          role: "user",
          content: "hello",
          timestamp: 1,
          origin: { kind: "h5", cwd: "/work/demo", name: "Demo" },
        },
        userMessage("plain"),
      ],
      entryIds: ["e1", "e2"],
      sessionId: "s1",
    };
    const source = createH5SessionSource(port);

    await source.initialize();

    const [fromH5, plain] = source.getState().messages as { origin?: { kind?: string } }[];
    expect(fromH5.origin).toEqual({ kind: "web" });
    expect(plain.origin).toBeUndefined();
  });
});

describe("h5 session source actions", () => {
  it("sends a prompt and marks the conversation running", async () => {
    const { port, source } = await opened();

    await expect(source.send("hello")).resolves.toBe(true);

    expect(port.log).toEqual(["prompt:hello"]);
    expect(source.getState().isRunning).toBe(true);
    expect(sessionSourceCanSend(source.getState())).toBe(false);
  });

  it("queues the second message while the first answer is running", async () => {
    const { port, source } = await opened();
    await source.send("first");

    await expect(source.send("second")).resolves.toBe(false);
    await source.sendQueued("second");

    expect(port.log).toEqual(["prompt:first", "prompt:second"]);
    port.push({ type: "queue_update", steering: [], followUp: ["second"] });
    expect(source.getState().queuedCount).toBe(1);
  });

  it("reports a failed dispatch as not accepted", async () => {
    const { port, source } = await opened();
    port.promptError = "dispatch_failed";

    await expect(source.send("hello")).resolves.toBe(false);
    expect(source.getState().error).toBe("dispatch_failed");
  });

  it("aborts the running answer", async () => {
    const { port, source } = await opened();
    await source.send("hello");

    await source.abort();

    expect(port.log).toEqual(["prompt:hello", "abort"]);
  });

  it("answers a permission request once and clears the card", async () => {
    const { port, source } = await opened();

    port.push({ type: "permission_request", toolCallId: "tc1", command: "rm -rf /" });
    expect(source.getState().pendingPermission).toEqual({
      toolCallId: "tc1",
      command: "rm -rf /",
    });

    await source.respondPermission("tc1", "allowed_once");

    expect(port.log).toEqual(["permission:tc1:allowed_once"]);
    expect(source.getState().pendingPermission).toBeNull();
  });

  it("carries the mode an escalation asks for and its reason to the dialog", async () => {
    const { port, source } = await opened();

    port.push({
      type: "permission_request",
      toolCallId: "tc9",
      command: "make -C /opt/toolchain",
      targetMode: "full-access",
      justification: "the toolchain lives outside the project",
    });

    expect(source.getState().pendingPermission).toEqual({
      toolCallId: "tc9",
      command: "make -C /opt/toolchain",
      targetMode: "full-access",
      justification: "the toolchain lives outside the project",
    });
  });

  it("collapses the card once nobody answers in time without deciding for them", async () => {
    vi.useFakeTimers();
    try {
      const { port, source } = await opened();
      port.push({ type: "permission_request", toolCallId: "tc1", command: "rm -rf /" });

      vi.advanceTimersByTime(H5_PERMISSION_CARD_TIMEOUT_MS + 1);

      expect(source.getState().pendingPermission).toBeNull();
      expect(port.log).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("switches to another conversation by binding it", async () => {
    const { port, source } = await opened();
    port.history_ = { messages: [userMessage("older")], entryIds: ["e1"], sessionId: "s1" };
    await source.reload();
    expect(source.getState().messages).toHaveLength(1);

    await source.switchSession("s9");

    expect(port.log).toEqual(["bind:s9"]);
    expect(source.getState().sessionId).toBe("s9");
    expect(source.getState().messages).toHaveLength(0);
  });

  it("keeps the current conversation when another page holds the target one", async () => {
    const { port, source } = await opened();
    port.history_ = { messages: [userMessage("older")], entryIds: ["e1"], sessionId: "s1" };
    await source.reload();
    port.bindError = H5_SESSION_IN_USE;

    await source.switchSession("s9");

    expect(source.blockage()?.kind).toBe(H5_SESSION_IN_USE);
    expect(source.getState().sessionId).toBe("s1");
    expect(source.getState().messages).toHaveLength(1);
  });

  it("starts a new conversation through the new-session route", async () => {
    const { port, source } = await opened();

    await source.createSession();

    expect(port.log).toEqual(["new"]);
    expect(source.getState().sessionId).toBe("s2");
    expect(source.getState().isNew).toBe(false);
  });

  it("refuses to dispatch anything once the session has ended", async () => {
    const { port, source } = await opened();

    port.push({ type: "h5_session_ended" });
    expect(source.getState().ended).toBe(true);
    expect(sessionSourceCanSend(source.getState())).toBe(false);

    await expect(source.send("hello")).resolves.toBe(false);
    await source.switchSession("s9");
    expect(port.log).toEqual([]);
  });

  it("switches model and reports it back through the state", async () => {
    const { port, source } = await opened();

    await source.selectModel({ provider: "openai", modelId: "gpt" });

    expect(port.log).toEqual(["model:openai/gpt"]);
    expect(source.getState().displayModel).toEqual({ provider: "openai", modelId: "gpt" });
  });
});

describe("h5 session source failure states", () => {
  it("leaves the lapsed confirmation to abort and the dropped stream, and can be retried", async () => {
    vi.useFakeTimers();
    try {
      const { port, source } = await opened();
      port.push({ type: "permission_request", toolCallId: "tc1", command: "rm -rf /" });

      vi.advanceTimersByTime(H5_PERMISSION_CARD_TIMEOUT_MS + 1);
      await source.abort();

      expect(port.log).toEqual(["abort"]);

      port.push({ type: "permission_request", toolCallId: "tc2", command: "rm -rf /" });
      vi.advanceTimersByTime(H5_PERMISSION_CARD_TIMEOUT_MS + 1);
      port.push({ type: "h5_connection_lost" });

      expect(source.getState().pendingPermission).toBeNull();
      expect(port.log.filter((entry) => entry.startsWith("permission:"))).toEqual([]);

      port.status_ = { ...port.status_, running: false };
      await expect(source.send("try another way")).resolves.toBe(true);
      expect(port.log).toContain("prompt:try another way");
    } finally {
      vi.useRealTimers();
    }
  });

  it("denies the pending command when the stream drops", async () => {
    const { port, source } = await opened();
    port.push({ type: "permission_request", toolCallId: "tc1", command: "rm -rf /" });

    port.push({ type: "h5_connection_lost" });

    expect(source.getState().pendingPermission).toBeNull();
    expect(source.notice()).toBe("connection_lost");
  });

  it("denies the pending command when the page goes away", async () => {
    const { port, source } = await opened();
    port.push({ type: "permission_request", toolCallId: "tc1", command: "rm -rf /" });

    source.denyPendingPermission();
    await Promise.resolve();

    expect(port.log).toEqual(["permission:tc1:rejected"]);
    expect(source.getState().pendingPermission).toBeNull();
  });

  it("says the confirmation lapsed when the visitor switches sessions", async () => {
    const { port, source } = await opened();
    port.push({ type: "permission_request", toolCallId: "tc1", command: "rm -rf /" });

    await source.switchSession("s9");

    expect(port.log).toEqual(["bind:s9"]);
    expect(source.getState().pendingPermission).toBeNull();
    expect(source.notice()).toBe("permission_stale");
  });

  it("stays quiet when the stream drops with nothing waiting on an answer", async () => {
    const { port, source } = await opened();

    port.push({ type: "h5_connection_lost" });

    expect(source.notice()).toBeNull();
  });

  it("offers the way back to the list once the session has ended, without starting a new one", async () => {
    const { port, source } = await opened();

    port.push({ type: "h5_session_ended" });

    expect(source.blockage()).toEqual({ kind: "session_ended", exits: ["back_to_list"] });
    source.dismissBlockage();
    expect(source.blockage()).toBeNull();
    expect(source.getState().ended).toBe(true);
    expect(port.log).toEqual([]);
  });

  it("names the conflict when the target session sits in another page", async () => {
    const { port, source } = await opened();
    port.history_ = { messages: [userMessage("older")], entryIds: ["e1"], sessionId: "s1" };
    await source.reload();
    port.bindError = H5_SESSION_IN_USE;

    await source.switchSession("s9");

    expect(source.blockage()).toEqual({ kind: "session_in_use", exits: ["back_to_list"] });
    expect(source.getState().error).toBeNull();
    expect(source.getState().sessionId).toBe("s1");
    source.dismissBlockage();
    expect(source.blockage()).toBeNull();
  });

  it("says the session is gone when binding finds nothing", async () => {
    const { port, source } = await opened();
    port.bindError = "session_not_found";

    await source.switchSession("s9");

    expect(source.blockage()?.kind).toBe("session_not_found");
  });

  it("turns a full queue into a notice instead of failing the conversation", async () => {
    const { port, source } = await opened();
    port.promptError = "queue_full";

    await expect(source.send("hello")).resolves.toBe(false);

    expect(source.notice()).toBe("queue_full");
    expect(source.getState().error).toBeNull();
  });

  it("turns a full house on the send path into its own notice", async () => {
    const { port, source } = await opened();
    port.promptError = "busy";

    await expect(source.send("hello")).resolves.toBe(false);

    expect(source.notice()).toBe("busy");
    expect(source.getState().error).toBeNull();
  });

  it("says the confirmation is stale when its gate is already gone", async () => {
    const { port, source } = await opened();
    port.push({ type: "permission_request", toolCallId: "tc1", command: "rm -rf /" });
    port.permissionResolved = false;

    await source.respondPermission("tc1", "allowed_once");

    expect(source.notice()).toBe("permission_stale");
    expect(source.getState().pendingPermission).toBeNull();
  });

  it("clears a notice once the visitor acknowledges it", async () => {
    const { port, source } = await opened();
    port.promptError = "queue_full";
    await source.send("hello");

    source.dismissNotice();

    expect(source.notice()).toBeNull();
  });
});

describe("h5 session source events", () => {
  it("streams an answer into the streaming reader and settles it into the transcript", async () => {
    const { port, source } = await opened();
    const seen: boolean[] = [];
    source.streaming.subscribe(() => seen.push(source.streaming.getSnapshot().isStreaming));

    port.push({ type: "agent_start" });
    port.push({ type: "message_update", message: { role: "assistant", content: [{ type: "text", text: "par" }] } });
    expect(source.streaming.getSnapshot().isStreaming).toBe(true);

    port.push({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "partial" }], timestamp: 5 },
    });
    port.push({ type: "agent_settled" });

    expect(seen.length).toBeGreaterThan(0);
    expect(source.getState().messages.map((message) => message.role)).toEqual(["assistant"]);
    expect(source.getState().isRunning).toBe(false);
  });

  it("reloads the transcript once a turn is over", async () => {
    const { port, source } = await opened();
    port.history_ = {
      messages: [userMessage("hi"), assistantMessage("yo")],
      entryIds: ["e1", "e2"],
      sessionId: "s1",
    };

    port.push({ type: "agent_start" });
    port.push({
      type: "agent_end",
      messages: [assistantMessage("yo")],
      willRetry: false,
    });
    port.push({ type: "agent_settled" });
    await vi.waitFor(() => {
      expect(source.getState().messages).toHaveLength(2);
    });

    expect(source.getState().entryIds).toEqual(["e1", "e2"]);
    expect(source.getState().userMessageHistory).toEqual(["hi"]);
  });

  it("stops listening once disposed", async () => {
    const { port, source } = await opened();
    source.dispose();

    port.push({ type: "agent_start" });

    expect(source.getState().isRunning).toBe(false);
  });
});

describe("h5 session source state", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the same state reference until something changes", async () => {
    const { port, source } = await opened();

    const first = source.getState();
    expect(source.getState()).toBe(first);

    port.push({ type: "queue_update", steering: [], followUp: ["a", "b"] });

    const second = source.getState();
    expect(second).not.toBe(first);
    expect(second.queuedCount).toBe(2);
  });
});
