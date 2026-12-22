// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { ContextMenuProvider } from "@/components/ui/ContextMenu";
import { deriveDesktopSessionSourceState, type DesktopSessionSnapshot } from "@/lib/client/desktop-session-source";
import type { SessionSource, SessionSourceState } from "@/lib/shared/session-source";
import type { SessionStreamingSnapshot } from "@/lib/shared/streaming-snapshot";
import type { AgentMessage } from "@/lib/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

beforeEach(() => {
  window.localStorage.clear();
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal(
    "fetch",
    async () => new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } }),
  );
});

const EMPTY_STREAM: SessionStreamingSnapshot = {
  isStreaming: false,
  isThinking: false,
  hasContent: false,
  streamingMessage: null,
};

function baseSnapshot(overrides: Partial<DesktopSessionSnapshot> = {}): DesktopSessionSnapshot {
  return {
    sessionId: null,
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
    modelRetries: [],
    liveModelRetries: [],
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
    isBackgroundSession: false,
    executionOwnership: "session",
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
    ...overrides,
  };
}

function makeSource(initialMessages: AgentMessage[], running: boolean, initialStream: SessionStreamingSnapshot) {
  let snapshot: DesktopSessionSnapshot = baseSnapshot({ messages: initialMessages, running, streaming: running });
  let stream: SessionStreamingSnapshot = initialStream;
  const stateListeners = new Set<() => void>();
  const streamListeners = new Set<() => void>();
  let cachedState: SessionSourceState | null = null;
  const source: SessionSource = {
    handles: {
      scrollContainer: { current: null },
      messagesEnd: { current: null },
      lastUserMessage: { current: null },
      pendingScrollToBottom: { current: false },
    },
    streaming: {
      subscribe: (listener) => {
        streamListeners.add(listener);
        return () => streamListeners.delete(listener);
      },
      getSnapshot: () => stream,
    },
    getState: () => {
      if (!cachedState) cachedState = deriveDesktopSessionSourceState(snapshot);
      return cachedState;
    },
    subscribe: (listener) => {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    send: async () => true,
    sendQueued: async () => {},
    abort: async () => {},
    selectModel: async () => {},
    switchSession: async () => {},
    createSession: async () => {},
  };
  return {
    source,
    setSnapshot(next: Partial<DesktopSessionSnapshot>) {
      snapshot = { ...snapshot, ...next };
      cachedState = null;
      for (const listener of stateListeners) listener();
    },
    setStream(next: SessionStreamingSnapshot) {
      stream = next;
      for (const listener of streamListeners) listener();
    },
  };
}

function assistant(content: AgentMessage["content"], timestamp = 1000): AgentMessage {
  return { role: "assistant", content, model: "m", provider: "p", timestamp } as unknown as AgentMessage;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount(source: SessionSource) {
  await act(async () => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(
          ToastProvider,
          null,
          createElement(
            ContextMenuProvider,
            null,
            createElement(ChatWindow, {
              source,
              session: null,
              newSessionCwd: "/repo",
              onOpenSession: () => {},
              textSelectionEnabled: false,
            }),
          ),
        ),
      ),
    );
  });
  await flush();
}

function toolRow(toolName: string): HTMLElement {
  const rows = [...container.querySelectorAll<HTMLElement>(".tool-row")];
  const row = rows.find((candidate) => candidate.textContent?.includes(toolName));
  expect(row, `tool row for ${toolName}`).toBeTruthy();
  return row as HTMLElement;
}

function thinkingRow(index = 0): HTMLElement {
  const rows = [...container.querySelectorAll<HTMLElement>(".thinking-header")];
  const row = rows[index];
  expect(row, `thinking row ${index}`).toBeTruthy();
  return row as HTMLElement;
}

describe("thinking block fold lifecycle", () => {
  it("streams thinking expanded and folds it once the thinking phase ends", async () => {
    const user: AgentMessage = { role: "user", content: "hi", timestamp: 900 };
    const streamingThinking = assistant([{ type: "thinking", thinking: "first line\nsecond line" }], 1000);
    const h = makeSource([user], true, {
      isStreaming: true,
      isThinking: true,
      hasContent: true,
      streamingMessage: streamingThinking,
    });
    await mount(h.source);

    expect(thinkingRow().getAttribute("aria-expanded")).toBe("true");
    const expandedText = container.querySelector(".thinking-expanded")?.textContent ?? "";
    expect(expandedText).toContain("first line");
    expect(expandedText).toContain("second line");

    const streamingAnswer = assistant(
      [
        { type: "thinking", thinking: "first line\nsecond line" },
        { type: "text", text: "answer" },
      ],
      1000,
    );
    await act(async () => {
      h.setStream({ isStreaming: true, isThinking: false, hasContent: true, streamingMessage: streamingAnswer });
    });
    await flush();

    expect(thinkingRow().getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".thinking-expanded")).toBeNull();
  });

  it("keeps a manually collapsed streaming thinking block closed through updates and phase end", async () => {
    const user: AgentMessage = { role: "user", content: "hi", timestamp: 900 };
    const h = makeSource([user], true, {
      isStreaming: true,
      isThinking: true,
      hasContent: true,
      streamingMessage: assistant([{ type: "thinking", thinking: "working" }], 1000),
    });
    await mount(h.source);

    await act(async () => {
      thinkingRow().click();
    });
    await flush();
    expect(thinkingRow().getAttribute("aria-expanded")).toBe("false");

    const nextThinking = assistant([{ type: "thinking", thinking: "working more" }], 1000);
    await act(async () => {
      h.setStream({ isStreaming: true, isThinking: true, hasContent: true, streamingMessage: nextThinking });
    });
    await flush();
    expect(thinkingRow().getAttribute("aria-expanded")).toBe("false");

    const answer = assistant(
      [
        { type: "thinking", thinking: "working more" },
        { type: "text", text: "done" },
      ],
      1000,
    );
    await act(async () => {
      h.setStream({ isStreaming: true, isThinking: false, hasContent: true, streamingMessage: answer });
    });
    await flush();
    expect(thinkingRow().getAttribute("aria-expanded")).toBe("false");
  });

  it("folds a streaming thinking block reopened during the phase once the phase ends", async () => {
    const user: AgentMessage = { role: "user", content: "hi", timestamp: 900 };
    const h = makeSource([user], true, {
      isStreaming: true,
      isThinking: true,
      hasContent: true,
      streamingMessage: assistant([{ type: "thinking", thinking: "working" }], 1000),
    });
    await mount(h.source);

    await act(async () => {
      thinkingRow().click();
    });
    await flush();
    expect(thinkingRow().getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      thinkingRow().click();
    });
    await flush();
    expect(thinkingRow().getAttribute("aria-expanded")).toBe("true");

    const answer = assistant(
      [
        { type: "thinking", thinking: "working" },
        { type: "text", text: "done" },
      ],
      1000,
    );
    await act(async () => {
      h.setStream({ isStreaming: true, isThinking: false, hasContent: true, streamingMessage: answer });
    });
    await flush();
    expect(thinkingRow().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("transcript block expansion while streaming", () => {
  it("keeps a manually expanded tool call open when the streaming message settles into the transcript", async () => {
    const user: AgentMessage = { role: "user", content: "hi", timestamp: 900 };
    const streamingAssistant = assistant([
      { type: "thinking", thinking: "…" },
      { type: "toolCall", toolCallId: "call-1", toolName: "read", input: { path: "/repo/a.txt" } },
    ]);
    const h = makeSource([user], true, {
      isStreaming: true,
      isThinking: true,
      hasContent: true,
      streamingMessage: streamingAssistant,
    });
    await mount(h.source);

    const row = toolRow("a.txt");
    expect(row.getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      row.click();
    });
    await flush();
    expect(row.getAttribute("aria-expanded")).toBe("true");

    const settled = assistant([
      { type: "thinking", thinking: "…" },
      { type: "toolCall", toolCallId: "call-1", toolName: "read", input: { path: "/repo/a.txt" } },
    ]);
    await act(async () => {
      h.setSnapshot({ messages: [user, settled] });
      h.setStream({ ...EMPTY_STREAM, isStreaming: false });
    });
    await flush();

    expect(toolRow("a.txt").getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps a manually expanded tool call open when the next streaming update arrives", async () => {
    const user: AgentMessage = { role: "user", content: "hi", timestamp: 900 };
    const toolCall = assistant(
      [{ type: "toolCall", toolCallId: "call-1", toolName: "read", input: { path: "/repo/a.txt" } }],
      1000,
    );
    const h = makeSource([user, toolCall], true, {
      isStreaming: true,
      isThinking: true,
      hasContent: true,
      streamingMessage: assistant([{ type: "thinking", thinking: "next" }], 2000),
    });
    await mount(h.source);

    const row = toolRow("a.txt");
    expect(row.getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      row.click();
    });
    await flush();
    expect(toolRow("a.txt").getAttribute("aria-expanded")).toBe("true");

    const nextAssistant = assistant([{ type: "thinking", thinking: "next..." }], 2000);
    await act(async () => {
      h.setStream({ isStreaming: true, isThinking: true, hasContent: true, streamingMessage: nextAssistant });
    });
    await flush();
    expect(toolRow("a.txt").getAttribute("aria-expanded")).toBe("true");

    await act(async () => {
      h.setSnapshot({ messages: [user, toolCall, nextAssistant] });
      h.setStream({ ...EMPTY_STREAM });
    });
    await flush();
    expect(toolRow("a.txt").getAttribute("aria-expanded")).toBe("true");
  });
});
