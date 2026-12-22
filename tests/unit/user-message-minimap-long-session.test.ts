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

const PAIRS = 40;
const SCROLL_TO_CALLS: ScrollToOptions[] = [];

beforeEach(() => {
  SCROLL_TO_CALLS.length = 0;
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
  Element.prototype.scrollTo = function (this: Element, options?: ScrollToOptions | number) {
    if (typeof options === "object" && options !== null) SCROLL_TO_CALLS.push(options);
  } as typeof Element.prototype.scrollTo;
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal(
    "fetch",
    async () => new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const EMPTY_STREAM: SessionStreamingSnapshot = {
  isStreaming: false,
  isThinking: false,
  hasContent: false,
  streamingMessage: null,
};

function baseSnapshot(overrides: Partial<DesktopSessionSnapshot>): DesktopSessionSnapshot {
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

function makeLongSession() {
  const messages: AgentMessage[] = [];
  const entryIds: string[] = [];
  const entryTimestamps: number[] = [];
  for (let i = 0; i < PAIRS; i++) {
    messages.push({ role: "user", content: `question ${i}`, timestamp: 1_000 + i * 2 } as AgentMessage);
    entryIds.push(`entry-${i * 2}`);
    entryTimestamps.push(1_000 + i * 2);
    messages.push({
      role: "assistant",
      content: [{ type: "text", text: `answer ${i}` }],
      model: "m",
      provider: "p",
      timestamp: 1_001 + i * 2,
    } as unknown as AgentMessage);
    entryIds.push(`entry-${i * 2 + 1}`);
    entryTimestamps.push(1_001 + i * 2);
  }
  return { messages, entryIds, entryTimestamps };
}

function makeSource(snapshot: DesktopSessionSnapshot): SessionSource {
  let cachedState: SessionSourceState | null = null;
  return {
    handles: {
      scrollContainer: { current: null },
      messagesEnd: { current: null },
      lastUserMessage: { current: null },
      pendingScrollToBottom: { current: false },
    },
    streaming: {
      subscribe: () => () => {},
      getSnapshot: () => EMPTY_STREAM,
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

function tickIds(): string[] {
  return [...container.querySelectorAll<HTMLElement>("[data-minimap-item-id]")].map(
    (element) => element.dataset.minimapItemId ?? "",
  );
}

const FULL_TICK_IDS = Array.from({ length: PAIRS }, (_, index) => `entry-${index * 2}`);

describe("UserMessageMinimap in a long session", () => {
  it("keeps ticks for every user message even when earlier ones are outside the rendered window", async () => {
    const session = makeLongSession();
    await mount(makeSource(baseSnapshot(session)));

    expect(tickIds()).toEqual(FULL_TICK_IDS);
    expect(container.querySelector('[data-entry-id="entry-0"]')).toBeNull();
  });

  it("expands the window before scrolling and highlighting when clicking a tick outside it", async () => {
    const session = makeLongSession();
    await mount(makeSource(baseSnapshot(session)));
    const tick = container.querySelector<HTMLElement>('[data-minimap-item-id="entry-0"]');
    if (!tick) throw new Error("missing earliest tick");

    await act(async () => {
      tick.click();
    });
    await flush();

    expect(container.querySelector('[data-entry-id="entry-0"]')).not.toBeNull();
    expect(container.querySelector('[data-entry-id="entry-0"] .search-flash')).not.toBeNull();
    expect(SCROLL_TO_CALLS.some((options) => options.behavior === "smooth")).toBe(true);
    expect(tickIds()).toEqual(FULL_TICK_IDS);
  });

  it("keeps the full tick list in order after scrolling expands an earlier window", async () => {
    const session = makeLongSession();
    await mount(makeSource(baseSnapshot(session)));
    const transcript = container.querySelector<HTMLElement>(".chat-transcript");
    if (!transcript) throw new Error("missing transcript");

    await act(async () => {
      transcript.dispatchEvent(new Event("scroll"));
    });
    await flush();

    expect(container.querySelector('[data-entry-id="entry-0"]')).not.toBeNull();
    expect(tickIds()).toEqual(FULL_TICK_IDS);
  });
});
