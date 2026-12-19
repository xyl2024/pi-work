"use client";

import { useEffect, useMemo, useRef } from "react";
import type {
  AgentMessage,
  ChangeMarker,
  CompactionPoint,
  SessionInfo,
  SystemPromptChange,
  ToolInfo,
  ToolResultMessage,
  ToolSelection,
} from "@/lib/shared/types";
import type { AgentPhase, ContextUsage, RetryInfo, SessionStats } from "@/lib/shared/session-runtime-state";
import type { ContextComposition } from "@/lib/shared/context-composition";
import type { LiveSystemPromptBatch } from "@/lib/shared/system-prompt-batches";
import type { ThinkingLevelOption } from "@/lib/shared/thinking-level-utils";
import type { SandboxMode, SandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { ExecutionOwnership } from "@/lib/shared/session-runtime";
import { sessionExecutionIsCallerOwned } from "@/lib/shared/session-execution-ownership";
import {
  sessionSourceCanSend,
  type SessionPermissionDecision,
  type SessionPendingPermission,
  type SessionSource,
  type SessionSourceHandles,
  type SessionSourceImage,
  type SessionSourceModelOption,
  type SessionSourceModelRef,
  type SessionSourceState,
} from "@/lib/shared/session-source";
import type { SessionStreamingReader } from "@/lib/shared/streaming-snapshot";
import type { AskUserQuestionsCardState } from "@/lib/shared/ask-user-questions-session";
import type { AskUserQuestionAnswer } from "@/lib/shared/ask-user-questions-tool-types";
import { useAgentSession } from "@/hooks/useAgentSession";
import type { AttachedImage, UseAgentSessionOptions, UseAgentSessionResult } from "@/hooks/useAgentSession/types";
import { useSessionUiState, setAgentControls } from "@/hooks/sessionUiStore";
import { getStreamingSnapshot, subscribeStreaming } from "@/hooks/streamingMessageStore";
import { useSuggestedPrompt, type SuggestedPromptPush } from "@/components/chat/chat-window/hooks/useSuggestedPrompt";
import { selectSuggestionLeafId } from "@/lib/client/suggested-prompt-state";

export interface DesktopSessionSnapshot {
  sessionId: string | null;
  loading: boolean;
  loadError: string | null;
  runtimeError: string | null;
  isNew: boolean;
  sessionInfo: SessionInfo | null;
  messages: AgentMessage[];
  entryIds: string[];
  entryTimestamps: (number | undefined)[];
  compactionPoints: CompactionPoint[];
  changeMarkers: ChangeMarker[];
  systemPromptChanges: SystemPromptChange[];
  liveSystemPromptBatches: LiveSystemPromptBatch[];
  inFlightToolResults: Map<string, ToolResultMessage>;
  activeLeafId: string | null;
  running: boolean;
  streaming: boolean;
  agentPhase: AgentPhase;
  retryInfo: RetryInfo | null;
  displayModel: SessionSourceModelRef | null;
  currentModel: SessionSourceModelRef | null;
  newSessionModel: SessionSourceModelRef | null;
  modelList: SessionSourceModelOption[];
  modelNames: Record<string, string>;
  modelIcons: Record<string, string>;
  modelThinkingLevels: Record<string, string[]>;
  modelThinkingLevelMaps: Record<string, Record<string, string | null>>;
  thinkingLevel: ThinkingLevelOption;
  sandboxPolicy: SandboxPolicy;
  isBackgroundSession: boolean;
  executionOwnership: ExecutionOwnership;
  toolSelection: ToolSelection;
  availableTools: ToolInfo[];
  toolsLoading: boolean;
  toolsError: string | null;
  userMessageHistory: string[];
  suggestedPrompt: string | null;
  subagentRefreshKey: number;
  contextUsage: ContextUsage | null;
  sessionStats: SessionStats;
  contextComposition: ContextComposition | null;
  askUserQuestions: ReadonlyMap<string, AskUserQuestionsCardState>;
  askUserQuestionAnswers: ReadonlyMap<string, AskUserQuestionAnswer[]>;
  queuedCount: number;
  ended: boolean;
  pendingPermission: SessionPendingPermission | null;
}

export function deriveDesktopSessionSourceState(input: DesktopSessionSnapshot): SessionSourceState {
  return {
    sessionId: input.sessionId,
    loading: input.loading,
    error: input.loadError,
    runtimeError: input.runtimeError,
    isNew: input.isNew,
    sessionInfo: input.sessionInfo,
    messages: input.messages,
    entryIds: input.entryIds,
    entryTimestamps: input.entryTimestamps,
    compactionPoints: input.compactionPoints,
    changeMarkers: input.changeMarkers,
    systemPromptChanges: input.systemPromptChanges,
    liveSystemPromptBatches: input.liveSystemPromptBatches,
    inFlightToolResults: input.inFlightToolResults,
    activeLeafId: input.activeLeafId,
    isStreaming: input.streaming,
    isRunning: input.running,
    agentPhase: input.agentPhase,
    retryInfo: input.retryInfo,
    queuedCount: input.queuedCount,
    ended: input.ended,
    pendingPermission: input.pendingPermission,
    askUserQuestions: input.askUserQuestions,
    askUserQuestionAnswers: input.askUserQuestionAnswers,
    displayModel: input.displayModel,
    currentModel: input.currentModel,
    newSessionModel: input.newSessionModel,
    modelList: input.modelList,
    modelNames: input.modelNames,
    modelIcons: input.modelIcons,
    modelThinkingLevels: input.modelThinkingLevels,
    modelThinkingLevelMaps: input.modelThinkingLevelMaps,
    thinkingLevel: input.thinkingLevel,
    sandboxPolicy: input.sandboxPolicy,
    isBackgroundSession: input.isBackgroundSession,
    executionOwnership: input.executionOwnership,
    toolSelection: input.toolSelection,
    availableTools: input.availableTools,
    toolsLoading: input.toolsLoading,
    toolsError: input.toolsError,
    userMessageHistory: input.userMessageHistory,
    suggestedPrompt: input.suggestedPrompt,
    subagentRefreshKey: input.subagentRefreshKey,
    contextUsage: input.contextUsage,
    sessionStats: input.sessionStats,
    contextComposition: input.contextComposition,
  };
}

export interface DesktopSessionPort {
  handles: SessionSourceHandles;
  streaming: SessionStreamingReader;
  read(): DesktopSessionSnapshot;
  subscribe(listener: () => void): () => void;
  send(text: string, images?: readonly SessionSourceImage[]): Promise<boolean>;
  steer(text: string, images?: readonly SessionSourceImage[]): Promise<void>;
  abort(): Promise<void>;
  respondPermission(toolCallId: string, decision: SessionPermissionDecision): Promise<void>;
  answerAskUserQuestions(toolCallId: string, answers: AskUserQuestionAnswer[]): Promise<void>;
  setModel(model: SessionSourceModelRef): Promise<void>;
  setThinkingLevel(level: ThinkingLevelOption): Promise<void>;
  setTools(selection: ToolSelection): Promise<void>;
  ensureTools(): Promise<void>;
  setSandboxMode(mode: SandboxMode): Promise<void>;
  navigate(entryId: string | null): Promise<void>;
  compact(): Promise<void>;
  openSession(sessionId: string): void;
  requestNewSession(): void;
}

async function settle(action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch {}
}

export function createDesktopSessionSource(port: DesktopSessionPort): SessionSource {
  let cachedInput: DesktopSessionSnapshot | null = null;
  let cachedState: SessionSourceState | null = null;

  const getState = (): SessionSourceState => {
    const input = port.read();
    if (input !== cachedInput || cachedState === null) {
      cachedInput = input;
      cachedState = deriveDesktopSessionSourceState(input);
    }
    return cachedState;
  };

  const send = async (text: string, images?: readonly SessionSourceImage[]): Promise<boolean> => {
    if (!sessionSourceCanSend(getState())) return false;
    try {
      return await port.send(text, images);
    } catch {
      return false;
    }
  };

  return {
    handles: port.handles,
    getState,
    subscribe: (listener) => port.subscribe(listener),
    streaming: port.streaming,
    send,
    async sendQueued(text, images) {
      await settle(() => port.steer(text, images));
    },
    async abort() {
      await settle(() => port.abort());
    },
    async respondPermission(toolCallId, decision) {
      await settle(() => port.respondPermission(toolCallId, decision));
    },
    async answerAskUserQuestions(toolCallId, answers) {
      await port.answerAskUserQuestions(toolCallId, answers);
    },
    async selectModel(model) {
      await settle(() => port.setModel(model));
    },
    async selectThinkingLevel(level) {
      await settle(() => port.setThinkingLevel(level));
    },
    async selectTools(selection) {
      if (sessionExecutionIsCallerOwned(getState())) return;
      await settle(() => port.setTools(selection));
    },
    async ensureTools() {
      await settle(() => port.ensureTools());
    },
    async setSandboxMode(mode) {
      if (sessionExecutionIsCallerOwned(getState())) return;
      await settle(() => port.setSandboxMode(mode));
    },
    async navigate(entryId) {
      await settle(() => port.navigate(entryId));
    },
    async compact() {
      await settle(() => port.compact());
    },
    async switchSession(sessionId) {
      port.openSession(sessionId);
    },
    async createSession() {
      port.requestNewSession();
    },
  };
}

export interface DesktopSessionSourceOptions extends UseAgentSessionOptions {
  onOpenSession(sessionId: string): void;
  onNewSessionRequest(): void;
}

function toAttachedImages(images?: readonly SessionSourceImage[]): AttachedImage[] | undefined {
  return images?.map((image) => ({ data: image.data, mimeType: image.mimeType, previewUrl: "" }));
}

function desktopSessionSnapshot(
  agent: UseAgentSessionResult,
  ui: { contextUsage: ContextUsage | null; sessionStats: SessionStats; contextComposition: ContextComposition | null },
  suggestedPrompt: string | null,
): DesktopSessionSnapshot {
  return {
    sessionId: agent.currentSessionId,
    loading: agent.loading,
    loadError: agent.error,
    runtimeError: agent.runtimeError,
    isNew: agent.isNew,
    sessionInfo: agent.data?.info ?? null,
    messages: agent.messages,
    entryIds: agent.entryIds,
    entryTimestamps: agent.entryTimestamps,
    compactionPoints: agent.compactionPoints,
    changeMarkers: agent.changeMarkers,
    systemPromptChanges: agent.systemPromptChanges,
    liveSystemPromptBatches: agent.liveSystemPromptBatches,
    inFlightToolResults: agent.inFlightToolResults,
    activeLeafId: agent.activeLeafId,
    running: agent.agentRunning,
    streaming: agent.streamState.isStreaming,
    agentPhase: agent.agentPhase,
    retryInfo: agent.retryInfo,
    displayModel: agent.displayModel,
    currentModel: agent.currentModel,
    newSessionModel: agent.newSessionModel,
    modelList: agent.modelList,
    modelNames: agent.modelNames,
    modelIcons: agent.modelIcons,
    modelThinkingLevels: agent.modelThinkingLevels,
    modelThinkingLevelMaps: agent.modelThinkingLevelMaps,
    thinkingLevel: agent.thinkingLevel,
    sandboxPolicy: agent.sandboxPolicy,
    isBackgroundSession: agent.isBackgroundSession,
    executionOwnership: agent.executionOwnership,
    toolSelection: agent.toolSelection,
    availableTools: agent.availableTools,
    toolsLoading: agent.toolsLoading,
    toolsError: agent.toolsError,
    userMessageHistory: agent.userMessageHistory,
    suggestedPrompt: suggestedPrompt,
    subagentRefreshKey: agent.subagentRefreshKey,
    contextUsage: ui.contextUsage,
    sessionStats: ui.sessionStats,
    contextComposition: ui.contextComposition,
    askUserQuestions: agent.askUserQuestions,
    askUserQuestionAnswers: agent.askUserQuestionAnswers,
    queuedCount: 0,
    ended: false,
    pendingPermission: null,
  };
}

export function useDesktopSessionSource(options: DesktopSessionSourceOptions): SessionSource {
  const suggestedPromptPushRef = useRef<(push: SuggestedPromptPush) => void>(() => {});
  const agent = useAgentSession({
    ...options,
    onSuggestedPrompt: (push) => suggestedPromptPushRef.current(push),
  });
  const ui = useSessionUiState();
  const suggestedPromptBusy = agent.agentRunning && agent.agentPhase?.kind !== "compacting";
  const suggestedPrompt = useSuggestedPrompt({
    sessionId: agent.currentSessionId,
    leafId: selectSuggestionLeafId(agent.entryIds),
    busy: suggestedPromptBusy,
  });
  suggestedPromptPushRef.current = suggestedPrompt.handleSuggestionPushed;
  const suggestedPromptBusyRef = useRef(false);
  const handleSuggestedPromptTurnStarted = suggestedPrompt.handleTurnStarted;
  useEffect(() => {
    if (suggestedPromptBusy && !suggestedPromptBusyRef.current) handleSuggestedPromptTurnStarted();
    suggestedPromptBusyRef.current = suggestedPromptBusy;
  }, [suggestedPromptBusy, handleSuggestedPromptTurnStarted]);
  const streamingKey = options.controllerId ?? options.session?.id ?? "default";

  const snapshot = desktopSessionSnapshot(agent, ui, suggestedPrompt.suggestion);
  const snapshotRef = useRef<DesktopSessionSnapshot | null>(null);
  snapshotRef.current = snapshot;

  const agentRef = useRef(agent);
  agentRef.current = agent;

  const streamingKeyRef = useRef(streamingKey);
  streamingKeyRef.current = streamingKey;

  const listenersRef = useRef(new Set<() => void>());

  const openSessionRef = useRef(options.onOpenSession);
  openSessionRef.current = options.onOpenSession;
  const newSessionRef = useRef(options.onNewSessionRequest);
  newSessionRef.current = options.onNewSessionRequest;

  const handlesRef = useRef<SessionSourceHandles>({
    scrollContainer: agent.scrollContainerRef,
    messagesEnd: agent.messagesEndRef,
    lastUserMessage: agent.lastUserMsgRef,
    pendingScrollToBottom: agent.pendingScrollToBottomRef,
  });

  const streamReader = useMemo(
    () => ({
      getSnapshot: () => getStreamingSnapshot(streamingKeyRef.current),
      subscribe: (listener: () => void) => subscribeStreaming(streamingKeyRef.current, listener),
    }),
    [],
  );

  const port = useMemo<DesktopSessionPort>(
    () => ({
      handles: handlesRef.current,
      read: () => snapshotRef.current as DesktopSessionSnapshot,
      subscribe(listener) {
        listenersRef.current.add(listener);
        return () => {
          listenersRef.current.delete(listener);
        };
      },
      streaming: streamReader,
      async send(text, images) {
        return agentRef.current.handleSend(text, toAttachedImages(images));
      },
      async steer(text, images) {
        await agentRef.current.handleSteer(text, toAttachedImages(images));
      },
      async abort() {
        await agentRef.current.handleAbort();
      },
      async respondPermission(toolCallId, decision) {
        const sessionId = snapshotRef.current?.sessionId;
        if (!sessionId) return;
        await fetch(`/api/agent/${encodeURIComponent(sessionId)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "permission_decision", toolCallId, decision }),
        });
      },
      async answerAskUserQuestions(toolCallId, answers) {
        await agentRef.current.handleAskUserQuestionsSubmit(toolCallId, answers);
      },
      async setModel(model) {
        await agentRef.current.handleModelChange(model.provider, model.modelId);
      },
      async setThinkingLevel(level) {
        await agentRef.current.handleThinkingLevelChange(level);
      },
      async setTools(selection) {
        await agentRef.current.handleToolSelectionChange(selection);
      },
      async ensureTools() {
        await agentRef.current.ensureAvailableTools();
      },
      async setSandboxMode(mode) {
        await agentRef.current.handleSandboxModeChange(mode);
      },
      async navigate(entryId) {
        if (!entryId) return;
        await agentRef.current.handleNavigate(entryId);
      },
      async compact() {
        await agentRef.current.handleCompact();
      },
      openSession: (sessionId) => openSessionRef.current(sessionId),
      requestNewSession: () => newSessionRef.current(),
    }),
    [streamReader],
  );

  const sourceRef = useRef<SessionSource | null>(null);
  if (sourceRef.current === null) sourceRef.current = createDesktopSessionSource(port);
  const source = sourceRef.current;

  const publishedRef = useRef(snapshot);
  useEffect(() => {
    if (publishedRef.current === snapshot) return;
    publishedRef.current = snapshot;
    for (const listener of listenersRef.current) listener();
  }, [snapshot]);

  const { isActive = true, controllerId } = options;
  const sandboxPolicy = agent.sandboxPolicy;
  const canSwitchSandboxMode = !agent.isBackgroundSession && !sessionExecutionIsCallerOwned(agent);
  const handleAbort = agent.handleAbort;
  const handleSandboxModeChange = agent.handleSandboxModeChange;
  useEffect(() => {
    if (!isActive) return;
    setAgentControls(
      {
        abortStreaming: handleAbort,
        isStreaming: agent.agentRunning,
        sandboxPolicy,
        ...(canSwitchSandboxMode ? { setSandboxMode: (mode: SandboxMode) => handleSandboxModeChange(mode) } : {}),
      },
      controllerId,
    );
    return () => setAgentControls(null, controllerId);
  }, [
    isActive,
    agent.agentRunning,
    sandboxPolicy,
    canSwitchSandboxMode,
    controllerId,
    handleAbort,
    handleSandboxModeChange,
  ]);

  return source;
}
