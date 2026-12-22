// @vitest-environment jsdom
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { ContextMenuProvider } from "@/components/ui/ContextMenu";
import { deriveDesktopSessionSourceState, type DesktopSessionSnapshot } from "@/lib/client/desktop-session-source";
import { buildSessionContext } from "@/lib/server/sessions/reader";
import { MODEL_RETRY_ENTRY_TYPE, buildModelRetryEntryData } from "@/lib/shared/model-retry";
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

const created: string[] = [];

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

afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const EMPTY_STREAM: SessionStreamingSnapshot = {
  isStreaming: false,
  isThinking: false,
  hasContent: false,
  streamingMessage: null,
};

function baseSnapshot(overrides: Partial<DesktopSessionSnapshot> = {}): DesktopSessionSnapshot {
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

function makeSource(overrides: Partial<DesktopSessionSnapshot>) {
  const snapshot: DesktopSessionSnapshot = baseSnapshot(overrides);
  let cachedState: SessionSourceState | null = null;
  const stream: SessionStreamingSnapshot = EMPTY_STREAM;
  const source: SessionSource = {
    handles: {
      scrollContainer: { current: null },
      messagesEnd: { current: null },
      lastUserMessage: { current: null },
      pendingScrollToBottom: { current: false },
    },
    streaming: {
      subscribe: () => () => {},
      getSnapshot: () => stream,
    },
    getState: () => {
      if (!cachedState) cachedState = deriveDesktopSessionSourceState(snapshot);
      return cachedState;
    },
    subscribe: () => () => {},
    send: async () => true,
    sendQueued: async () => {},
    abort: async () => {},
    selectModel: async () => {},
    switchSession: async () => {},
    createSession: async () => {},
  };
  return source;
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
});

function rejectedSession() {
  const dir = mkdtempSync(path.join(tmpdir(), "pi-work-retry-refresh-"));
  created.push(dir);
  const sm = SessionManager.create(dir, dir);
  sm.appendMessage({ role: "user", content: [{ type: "text", text: "hello" }], timestamp: 1_000 } as never);
  sm.appendMessage({
    role: "assistant",
    content: [],
    api: "test-api",
    provider: "test-provider",
    model: "test-model",
    stopReason: "error",
    errorMessage: "rate limited",
    timestamp: 2_000,
  } as never);
  sm.appendCustomEntry(
    MODEL_RETRY_ENTRY_TYPE,
    buildModelRetryEntryData({ attempt: 1, maxAttempts: 3, delayMs: 60_000, errorMessage: "rate limited" }),
  );
  return buildSessionContext(sm.getEntries() as never, sm.getLeafId());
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
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function visibleText(): string {
  return container.textContent ?? "";
}

describe("model request retry across a session reload", () => {
  it("keeps the countdown running when the session is reloaded while the retry is still scheduled", async () => {
    const context = rejectedSession();
    const retry = context.modelRetries?.[0];
    if (!retry) throw new Error("expected a persisted model retry entry");
    const replay = {
      retry: { ...retry, timestamp: Date.now() },
      beforeMessageIndex: context.messages.length,
      settled: false,
    };
    const source = makeSource({
      messages: context.messages,
      entryIds: context.entryIds,
      entryTimestamps: context.entryTimestamps,
      modelRetries: context.modelRetries,
      liveModelRetries: [replay],
      running: true,
      streaming: true,
      agentPhase: { kind: "waiting_model" },
    });

    await mount(source);

    expect(visibleText()).toContain("Waiting to retry model request");
    expect(visibleText()).not.toContain("Model request retry cancelled");
  });

  it("keeps a cancelled retry above the message sent after it", async () => {
    const context = rejectedSession();
    const nextUser: AgentMessage = { role: "user", content: "try again", timestamp: 3_000 } as AgentMessage;
    const source = makeSource({
      messages: [...context.messages, nextUser],
      entryIds: context.entryIds,
      entryTimestamps: context.entryTimestamps,
      modelRetries: context.modelRetries,
      running: true,
      streaming: true,
      agentPhase: { kind: "waiting_model" },
    });

    await mount(source);

    const text = visibleText();
    expect(text).toContain("Model request retry cancelled");
    expect(text.indexOf("Model request retry cancelled")).toBeLessThan(text.indexOf("try again"));
  });
});
