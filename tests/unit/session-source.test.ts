import { describe, expect, it } from "vitest";

import {
  createDesktopSessionSource,
  deriveDesktopSessionSourceState,
  type DesktopSessionPort,
  type DesktopSessionSnapshot,
} from "@/lib/client/desktop-session-source";
import { sessionSourceCanSend, sessionSourceError, type SessionSource } from "@/lib/shared/session-source";
import {
  EMPTY_STREAMING_SNAPSHOT,
  isStreamingBodyMessage,
  isStreamingErrorMessage,
  streamingToolCallBlock,
  type SessionStreamingSnapshot,
} from "@/lib/shared/streaming-snapshot";
import type { AgentMessage } from "@/lib/shared/types";

function snapshotOf(overrides: Partial<DesktopSessionSnapshot> = {}): DesktopSessionSnapshot {
  return {
    sessionId: "s1",
    loading: false,
    loadError: null,
    runtimeError: null,
    isNew: false,
    sessionInfo: null,
    messages: [],
    entryIds: [],
    entryTimestamps: [],
    compactionPoints: [],
    changeMarkers: [],
    systemPromptChanges: [],
    liveSystemPromptBatches: [],
    inFlightToolResults: new Map(),
    activeLeafId: null,
    running: false,
    streaming: false,
    agentPhase: null,
    retryInfo: null,
    displayModel: null,
    currentModel: null,
    newSessionModel: null,
    modelList: [],
    modelNames: {},
    modelIcons: {},
    modelThinkingLevels: {},
    modelThinkingLevelMaps: {},
    thinkingLevel: "off",
    sandboxPolicy: { mode: "workspace-write", approval: "ask" },
    isBackgroundSession: false,
    executionOwnership: "session",
    toolSelection: "all",
    availableTools: [],
    toolsLoading: false,
    toolsError: null,
    userMessageHistory: [],
    suggestedPrompt: null,
    subagentRefreshKey: 0,
    contextUsage: null,
    sessionStats: null,
    contextComposition: null,
    askUserQuestions: new Map(),
    askUserQuestionAnswers: new Map(),
    queuedCount: 0,
    ended: false,
    pendingPermission: null,
    ...overrides,
  };
}

const userMessage = (text: string): AgentMessage => ({ role: "user", content: text, timestamp: 1 });
const assistantMessage = (text: string): AgentMessage => ({
  role: "assistant",
  content: [{ type: "text", text }],
  model: "m",
  provider: "p",
  timestamp: 2,
});

class FakeDesktopStore {
  snapshot = snapshotOf();
  streamingSnapshot: SessionStreamingSnapshot = EMPTY_STREAMING_SNAPSHOT;
  readonly log: string[] = [];
  sendResult = true;
  private readonly stateListeners = new Set<() => void>();
  private readonly streamingListeners = new Set<() => void>();

  update(patch: Partial<DesktopSessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.stateListeners) listener();
  }

  updateStreaming(patch: Partial<SessionStreamingSnapshot>): void {
    this.streamingSnapshot = { ...this.streamingSnapshot, ...patch };
    for (const listener of this.streamingListeners) listener();
  }

  readonly port: DesktopSessionPort = {
    handles: {
      scrollContainer: { current: null },
      messagesEnd: { current: null },
      lastUserMessage: { current: null },
      pendingScrollToBottom: { current: false },
    },
    streaming: {
      getSnapshot: () => this.streamingSnapshot,
      subscribe: (listener) => {
        this.streamingListeners.add(listener);
        return () => {
          this.streamingListeners.delete(listener);
        };
      },
    },
    read: () => this.snapshot,
    subscribe: (listener) => {
      this.stateListeners.add(listener);
      return () => {
        this.stateListeners.delete(listener);
      };
    },
    send: async (text) => {
      this.log.push(`send:${text}`);
      return this.sendResult;
    },
    steer: async (text) => {
      this.log.push(`steer:${text}`);
    },
    abort: async () => {
      this.log.push("abort");
    },
    respondPermission: async (toolCallId, decision) => {
      this.log.push(`permission:${toolCallId}:${decision}`);
    },
    answerAskUserQuestions: async (toolCallId, answers) => {
      this.log.push(`answers:${toolCallId}:${answers.length}`);
    },
    setModel: async (model) => {
      this.log.push(`model:${model.provider}/${model.modelId}`);
    },
    setThinkingLevel: async (level) => {
      this.log.push(`thinking:${level}`);
    },
    setTools: async (selection) => {
      this.log.push(`tools:${Array.isArray(selection) ? selection.join(",") : selection}`);
    },
    ensureTools: async () => {
      this.log.push("ensure-tools");
    },
    setSandboxMode: async (mode) => {
      this.log.push(`sandbox-mode:${mode}`);
    },
    navigate: async (entryId) => {
      this.log.push(`navigate:${entryId ?? "null"}`);
    },
    compact: async () => {
      this.log.push("compact");
    },
    openSession: (sessionId) => {
      this.log.push(`open:${sessionId}`);
    },
    requestNewSession: () => {
      this.log.push("new-session");
    },
  };

  source(): SessionSource {
    return createDesktopSessionSource(this.port);
  }
}

describe("deriveDesktopSessionSourceState", () => {
  it("单会话状态照原样搬进接口状态", () => {
    const state = deriveDesktopSessionSourceState(
      snapshotOf({
        sessionId: "s9",
        messages: [userMessage("hi")],
        entryIds: ["e1"],
        running: true,
        streaming: true,
        thinkingLevel: "high",
        sandboxPolicy: { mode: "full-access", approval: "never" },
        isNew: false,
        queuedCount: 2,
      }),
    );

    expect(state.sessionId).toBe("s9");
    expect(state.messages).toHaveLength(1);
    expect(state.entryIds).toEqual(["e1"]);
    expect(state.isRunning).toBe(true);
    expect(state.isStreaming).toBe(true);
    expect(state.thinkingLevel).toBe("high");
    expect(state.sandboxPolicy).toEqual({ mode: "full-access", approval: "never" });
    expect(state.queuedCount).toBe(2);
    expect(state.ended).toBe(false);
    expect(state.pendingPermission).toBeNull();
  });

  it("提问卡与乐观答案原样搬进接口状态", () => {
    const card = {
      toolCallId: "call-1",
      questions: [
        {
          question: "Where?",
          header: "Location",
          multiSelect: false,
          required: true,
          options: [
            { label: "src", description: "a" },
            { label: "tests", description: "b" },
          ],
        },
      ],
      timestamp: 1,
      answer: null,
    };
    const answer = { questionIndex: 0, selectedLabels: ["src"], otherText: null };
    const store = new FakeDesktopStore();
    store.update({
      askUserQuestions: new Map([[card.toolCallId, card]]),
      askUserQuestionAnswers: new Map([[card.toolCallId, [answer]]]),
    });

    const state = store.source().getState();

    expect(state.askUserQuestions.get("call-1")).toEqual(card);
    expect(state.askUserQuestionAnswers.get("call-1")).toEqual([answer]);
  });

  it("错误态先报载入错误再报运行错误", () => {
    const runtimeOnly = deriveDesktopSessionSourceState(snapshotOf({ runtimeError: "runtime boom" }));
    expect(sessionSourceError(runtimeOnly)).toBe("runtime boom");

    const both = deriveDesktopSessionSourceState(snapshotOf({ loadError: "load boom", runtimeError: "runtime boom" }));
    expect(both.error).toBe("load boom");
    expect(sessionSourceError(both)).toBe("load boom");
  });

  it("结束态与运行态决定还能不能再发", () => {
    expect(sessionSourceCanSend(deriveDesktopSessionSourceState(snapshotOf()))).toBe(true);
    expect(sessionSourceCanSend(deriveDesktopSessionSourceState(snapshotOf({ running: true })))).toBe(false);
    expect(sessionSourceCanSend(deriveDesktopSessionSourceState(snapshotOf({ ended: true })))).toBe(false);
  });
});

describe("createDesktopSessionSource", () => {
  it("发送、流式、结束三个阶段的状态迁移", async () => {
    const store = new FakeDesktopStore();
    const source = store.source();
    const seen: string[] = [];
    source.subscribe(() => seen.push(`messages:${source.getState().messages.length}`));

    expect(source.getState().messages).toHaveLength(0);
    expect(source.getState().isRunning).toBe(false);

    await source.send("hello");
    expect(store.log).toEqual(["send:hello"]);

    store.update({
      messages: [userMessage("hello")],
      running: true,
      streaming: true,
      entryIds: ["e1"],
    });
    store.updateStreaming({ isStreaming: true, hasContent: true, streamingMessage: userMessage("partial") });

    expect(source.getState().messages).toHaveLength(1);
    expect(source.getState().isRunning).toBe(true);
    expect(source.getState().isStreaming).toBe(true);
    expect(source.streaming.getSnapshot().isStreaming).toBe(true);

    store.update({
      messages: [userMessage("hello"), assistantMessage("world")],
      running: false,
      streaming: false,
      entryIds: ["e1", "e2"],
    });
    store.updateStreaming(EMPTY_STREAMING_SNAPSHOT);

    expect(source.getState().isRunning).toBe(false);
    expect(source.getState().messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(source.streaming.getSnapshot().isStreaming).toBe(false);
    expect(source.streaming.getSnapshot().streamingMessage).toBeNull();
    expect(seen.at(-1)).toBe("messages:2");
  });

  it("运行中不再重复派发发送，但排队发送照发", async () => {
    const store = new FakeDesktopStore();
    const source = store.source();

    store.update({ running: true });
    await expect(source.send("again")).resolves.toBe(false);
    expect(store.log).toEqual([]);

    await source.sendQueued("steer me");
    expect(store.log).toEqual(["steer:steer me"]);
  });

  it("发送失败时把结果如实交回", async () => {
    const store = new FakeDesktopStore();
    const source = store.source();
    store.sendResult = false;

    await expect(source.send("hello")).resolves.toBe(false);
    expect(store.log).toEqual(["send:hello"]);
  });

  it("中止交给实现", async () => {
    const store = new FakeDesktopStore();
    const source = store.source();
    store.update({ running: true, streaming: true });

    await source.abort();
    expect(store.log).toEqual(["abort"]);
  });

  it("权限应答带着工具调用与决策出去", async () => {
    const store = new FakeDesktopStore();
    const source = store.source();
    store.update({ pendingPermission: { toolCallId: "tc1", command: "rm -rf /" } });

    expect(source.getState().pendingPermission).toEqual({
      toolCallId: "tc1",
      command: "rm -rf /",
    });

    await source.respondPermission("tc1", "allowed_once");
    expect(store.log).toEqual(["permission:tc1:allowed_once"]);

    store.update({ pendingPermission: null });
    expect(source.getState().pendingPermission).toBeNull();
  });

  it("模型、思考档位、工具与权限档位各有入口", async () => {
    const store = new FakeDesktopStore();
    const source = store.source();

    await source.selectModel({ provider: "anthropic", modelId: "claude" });
    await source.selectThinkingLevel?.("high");
    await source.selectTools?.(["bash", "read"]);
    await source.ensureTools?.();
    await source.setSandboxMode?.("full-access");
    await source.compact?.();
    await source.navigate?.("e7");

    expect(store.log).toEqual([
      "model:anthropic/claude",
      "thinking:high",
      "tools:bash,read",
      "ensure-tools",
      "sandbox-mode:full-access",
      "compact",
      "navigate:e7",
    ]);
  });

  it("执行参数归调用方时，浏览器里的切换不再下发", async () => {
    const store = new FakeDesktopStore();
    store.update({ executionOwnership: "caller" });
    const source = store.source();

    expect(source.getState().executionOwnership).toBe("caller");
    await source.selectTools?.(["bash", "read"]);
    await source.setSandboxMode?.("full-access");

    expect(store.log).toEqual([]);
  });

  it("执行参数归会话自己时，切换照旧下发", async () => {
    const store = new FakeDesktopStore();
    const source = store.source();

    await source.selectTools?.(["bash", "read"]);
    await source.setSandboxMode?.("full-access");

    expect(store.log).toEqual(["tools:bash,read", "sandbox-mode:full-access"]);
  });

  it("切会话与新建会话走工作区回调", async () => {
    const store = new FakeDesktopStore();
    const source = store.source();

    await source.switchSession("s2");
    await source.createSession();

    expect(store.log).toEqual(["open:s2", "new-session"]);
  });

  it("结束态之后不再派发任何发送", async () => {
    const store = new FakeDesktopStore();
    const source = store.source();
    store.update({ ended: true });

    expect(source.getState().ended).toBe(true);
    await expect(source.send("hello")).resolves.toBe(false);
    expect(store.log).toEqual([]);
  });

  it("状态快照在没变化时保持同一引用，变化后换新", () => {
    const store = new FakeDesktopStore();
    const source = store.source();

    const first = source.getState();
    expect(source.getState()).toBe(first);

    store.update({ queuedCount: 3 });

    const second = source.getState();
    expect(second).not.toBe(first);
    expect(second.queuedCount).toBe(3);
  });

  it("流式快照单独订阅，状态订阅不受影响", () => {
    const store = new FakeDesktopStore();
    const source = store.source();
    let stateNotifications = 0;
    let streamingNotifications = 0;
    source.subscribe(() => {
      stateNotifications += 1;
    });
    source.streaming.subscribe(() => {
      streamingNotifications += 1;
    });

    store.updateStreaming({ isStreaming: true, streamingMessage: assistantMessage("chunk") });

    expect(stateNotifications).toBe(0);
    expect(streamingNotifications).toBe(1);
  });
});

describe("流式快照判定", () => {
  it("按最后一个块判定正文、工具调用与错误", () => {
    const body: AgentMessage = {
      role: "assistant",
      content: [{ type: "text", text: "hi" }],
      model: "m",
      provider: "p",
    };
    const toolCall: AgentMessage = {
      role: "assistant",
      content: [{ type: "toolCall", toolCallId: "tc1", toolName: "bash", input: { command: "ls" } }],
      model: "m",
      provider: "p",
    };
    const failed: AgentMessage = {
      role: "assistant",
      content: [{ type: "text", text: "oops" }],
      model: "m",
      provider: "p",
      stopReason: "error",
    };

    expect(isStreamingBodyMessage(body)).toBe(true);
    expect(isStreamingBodyMessage(toolCall)).toBe(false);
    expect(streamingToolCallBlock(toolCall)?.toolName).toBe("bash");
    expect(streamingToolCallBlock(body)).toBeNull();
    expect(isStreamingErrorMessage(failed)).toBe(true);
    expect(isStreamingErrorMessage(body)).toBe(false);
  });
});
