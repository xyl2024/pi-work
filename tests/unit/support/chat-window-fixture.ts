import { createElement, type ReactElement } from "react";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { ContextMenuProvider } from "@/components/ui/ContextMenu";
import { ToastProvider } from "@/components/ui/Toast";
import { I18nProvider } from "@/hooks/useI18n";
import { deriveDesktopSessionSourceState, type DesktopSessionSnapshot } from "@/lib/client/desktop-session-source";
import type { SessionSource, SessionSourceState } from "@/lib/shared/session-source";
import type { SessionStreamingSnapshot } from "@/lib/shared/streaming-snapshot";

export const EMPTY_SESSION_STREAM: SessionStreamingSnapshot = {
  isStreaming: false,
  isThinking: false,
  hasContent: false,
  streamingMessage: null,
};

export function baseDesktopSnapshot(overrides: Partial<DesktopSessionSnapshot> = {}): DesktopSessionSnapshot {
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

export function staticSessionSource(
  snapshot: DesktopSessionSnapshot,
  stream: SessionStreamingSnapshot = EMPTY_SESSION_STREAM,
): SessionSource {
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
}

export function chatWindowElement(source: SessionSource): ReactElement {
  return createElement(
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
  );
}
