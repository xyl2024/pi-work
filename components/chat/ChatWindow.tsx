"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronsDownUp, ChevronUp } from "lucide-react";
import type { AgentMessage, SessionInfo, SystemPromptChange } from "@/lib/shared/types";
import { systemPromptBatchesFromChange, type LiveSystemPromptBatch } from "@/lib/shared/system-prompt-batches";
import type { SessionSource, SessionSourceImage } from "@/lib/shared/session-source";
import type { ThinkingLevelOption } from "@/lib/shared/thinking-level-utils";
import {
  isStreamingBodyMessage,
  isStreamingErrorMessage,
  isStreamingToolCallMessage,
  streamingToolCallBlock,
} from "@/lib/shared/streaming-snapshot";
import { useSessionSourceState, useSessionStreaming } from "@/hooks/useSessionSource";
import { getChatBottomFrostMaskStyle } from "@/lib/shared/chatBottomFrostMask";
import {
  branchAnchorEntryId,
  buildChatTimeline,
  buildTimelineDividers,
  indexToolResults,
  isVisibleChatMessage,
  modelRetryRecordsByVisible,
  partitionTimelineDividers,
  systemPromptRecordsByVisible,
} from "@/lib/shared/chat-timeline";
import { groupLiveModelRetries, groupModelRetries, type ModelRetry } from "@/lib/shared/model-retry";
import { planAnchorRange, type AnchorAvailability, type AnchorItemKind } from "@/lib/shared/chat-anchor-order";
import { modelDisplayName } from "@/lib/shared/model-display";
import {
  decidePrepend,
  prependScrollCorrection,
  prependWindowStart,
  resolveTranscriptWindow,
  revealWindowStart,
  turnStartVisibleIndices,
} from "@/lib/shared/transcript-window";
import { summarizeTurnCallMetrics } from "@/lib/shared/turn-call-metrics";
import type { TurnCallSummary } from "@/lib/shared/turn-call-metrics";
import { sessionExportExtension, type SessionExportFormat } from "@/lib/shared/session-export";
import { MessageView, CollapseNonceProvider } from "./MessageView";
import { MessageCallMetricsProvider, type PiWorkUiReplyHandler } from "./message-view/context";
import { useSessionCallMetrics } from "@/hooks/useSessionCallMetrics";
import { StreamingBubble } from "./StreamingBubble";
import { StreamingMessageViewport } from "./StreamingMessageViewport";
import { ModelRetryRow } from "./ModelRetryRow";
import { ChatInput, type ChatInputHandle } from "./ChatInput";
import { ModelPickerModal } from "./ModelPickerModal";
import { Tooltip } from "../ui/Tooltip";
import { BackgroundJobsButton } from "./BackgroundJobsButton";
import { SubagentSessionsButton } from "./SubagentSessionsButton";
import { ChatCornerControl } from "./ChatCornerControl";
import { useSubagentSessions } from "./subagent-sessions/useSubagentSessions";
import {
  resolveChatCornerScrollTargets,
  visibleChatCornerControls,
  type ChatCornerControlId,
} from "@/lib/shared/chat-corner-controls";
import { runningBackgroundJobCount } from "@/lib/shared/background-jobs";
import { useCwdStatus } from "@/lib/client/status-stream-hooks";
import { UsefulTips } from "./UsefulTips";
import { AskUserQuestionsRuntimeProvider, type AskUserQuestionsRuntime } from "./ask-user-questions-panel/runtime";
import { ASK_PANEL_STYLES } from "./ask-user-questions-panel/constants";
import type { AskUserQuestionAnswer } from "@/lib/shared/ask-user-questions-tool-types";
import LoadingState from "../ui/LoadingState";
import { useDragDrop } from "@/hooks/useDragDrop";
import { useI18n } from "@/hooks/useI18n";
import { readAloudPlayer } from "@/lib/client/read-aloud-player";
import { useToast } from "@/components/ui/Toast";
import { useOptionalConfirm } from "../ui/ConfirmDialog";
import { CompactionDivider } from "./CompactionDivider";
import { ChangeDivider } from "./ChangeDivider";
import { SystemPromptBatchBlock } from "./SystemPromptBatchBlock";
import { setChatHeaderActions } from "@/hooks/chatHeaderActionsStore";
import type { SlashResource } from "@/lib/shared/slash-commands";
import { deliverPendingUsageSend } from "@/lib/client/usage-command";
import { setToolCallScrollCallback } from "@/hooks/toolCallScrollStore";
import { SessionSearch } from "../sessions/SessionSearch";
import {
  phaseLabel,
  phaseLoaderVariant,
  isGroupAnchor,
  findFinalAssistantIndex,
  hasDisplayableProcessMessage,
  carriesPiWorkUiCard,
  planTurnProcessItems,
  planRemainingAnchoredRecords,
} from "./chat-window/utils";
import { ProcessDetailsGroup } from "./chat-window/ProcessDetailsGroup";
import { useAutoNaming } from "./chat-window/hooks/useAutoNaming";
import { createFirstAssistantAnnouncer } from "@/lib/client/first-assistant-announcer";
import { useSessionNotifyBinding } from "./chat-window/hooks/useSessionNotifyBinding";
import { useSessionSearch } from "./chat-window/hooks/useSessionSearch";
import { useJumpHighlight } from "./chat-window/hooks/useJumpHighlight";
import { useScrollFollow } from "./chat-window/hooks/useScrollFollow";
import { jumpScrollToRow } from "@/lib/client/jump-scroll";
import { useStreamingViewportHeight } from "./chat-window/hooks/useStreamingViewportHeight";
import { useTextSelection } from "@/hooks/useTextSelection";
import { TextSelectionToolbar } from "./text-selection-toolbar";
import { sessionExecutionIsCallerOwned } from "@/lib/shared/session-execution-ownership";

interface ModelRetryChainView {
  key: string;
  retry: ModelRetry;
  live: boolean;
  settled: boolean;
  failed: boolean;
  cancelled: boolean;
}

interface Props {
  source: SessionSource;
  tabId?: string;
  isActive?: boolean;
  foreground?: boolean;
  session: SessionInfo | null;
  newSessionCwd: string | null;
  onFirstAssistantReady?: () => void;
  chatInputRef?: React.RefObject<ChatInputHandle | null>;
  scrollToEntryId?: string | null;
  onScrollComplete?: () => void;
  onNewSessionRequest?: () => void;
  onUsageRequest?: () => void;
  usageSendSignal?: number;
  takePendingUsageSend?: (tabId: string) => string | null;
  restorePendingUsageSend?: (tabId: string, prompt: string) => void;
  onOpenSession: (sessionId: string) => void;
  cwd?: string | null;
  onCwdChange?: (cwd: string) => void;
  onRenameCompleted?: () => void;
  onSessionNameChange?: (name: string) => void;
  onSessionInfoLoaded?: (session: SessionInfo) => void;
  onOpenFile?: (filePath: string, fileName: string, line?: number) => void;
  onOpenSkillsPanel?: () => void;
  onDraftChange?: (draft: { dirty: boolean; text: string; imageCount: number; cursorPosition: number }) => void;
  onAgentStatusChange?: (status: { running: boolean; streaming: boolean; error: string | null }) => void;
  textSelectionEnabled?: boolean;
  attachFiles?: boolean;
  voiceInputEnabled?: boolean;
  slashMenu?: boolean;
  dragDrop?: boolean;
  notifyChannels?: boolean;
  askUserQuestionsCards?: boolean;
}

function ChatWindowContent({
  source,
  tabId,
  isActive = true,
  foreground = true,
  session,
  newSessionCwd,
  onFirstAssistantReady,
  chatInputRef,
  scrollToEntryId,
  onScrollComplete,
  onNewSessionRequest,
  onUsageRequest,
  usageSendSignal = 0,
  takePendingUsageSend,
  restorePendingUsageSend,
  onOpenSession,
  cwd,
  onCwdChange,
  onRenameCompleted,
  onSessionNameChange,
  onSessionInfoLoaded,
  onOpenFile,
  onOpenSkillsPanel,
  onDraftChange,
  onAgentStatusChange,
  textSelectionEnabled = true,
  attachFiles = true,
  voiceInputEnabled = true,
  slashMenu = true,
  dragDrop = true,
  notifyChannels = true,
  askUserQuestionsCards = true,
}: Props) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const showToast = useCallback(
    (notification: Parameters<typeof toast.show>[0]) => {
      if (isActiveRef.current) toast.show(notification);
    },
    [toast],
  );
  const [slashResources, setSlashResources] = useState<SlashResource[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const sessionInfoReportedRef = useRef<string | null>(null);

  const state = useSessionSourceState(source);
  const {
    sessionId: currentSessionId,
    sessionInfo,
    loading,
    error,
    runtimeError,
    isNew,
    messages,
    entryIds,
    entryTimestamps,
    compactionPoints,
    changeMarkers,
    systemPromptChanges,
    liveSystemPromptBatches,
    modelRetries,
    liveModelRetries,
    inFlightToolResults,
    activeLeafId,
    isRunning: agentRunning,
    isStreaming,
    agentPhase,
    displayModel: displayModelValue,
    modelList,
    modelNames,
    modelIcons,
    modelThinkingLevels,
    modelThinkingLevelMaps,
    thinkingLevel,
    executionOwnership,
    userMessageHistory,
    suggestedPrompt,
    subagentRefreshKey,
    contextUsage,
    sessionStats,
    contextComposition,
    newSessionModel,
    askUserQuestions,
    askUserQuestionAnswers,
  } = state;
  const handleAskUserQuestionsSubmit = useCallback(
    (toolCallId: string, answers: AskUserQuestionAnswer[]) =>
      source.answerAskUserQuestions
        ? source.answerAskUserQuestions(toolCallId, answers)
        : Promise.reject(new Error("Question cards are unavailable here")),
    [source],
  );
  const askUserQuestionsRuntime = useMemo<AskUserQuestionsRuntime>(
    () => ({
      sessionId: currentSessionId,
      cardsEnabled: askUserQuestionsCards,
      agentRunning,
      cards: askUserQuestions,
      optimisticAnswers: askUserQuestionAnswers,
      submit: handleAskUserQuestionsSubmit,
    }),
    [
      currentSessionId,
      askUserQuestionsCards,
      agentRunning,
      askUserQuestions,
      askUserQuestionAnswers,
      handleAskUserQuestionsSubmit,
    ],
  );
  const {
    scrollContainer: scrollContainerRef,
    messagesEnd: messagesEndRef,
    lastUserMessage: lastUserMsgRef,
    pendingScrollToBottom: pendingScrollToBottomRef,
  } = source.handles;

  const handleSend = useCallback(
    (message: string, images?: SessionSourceImage[]) => source.send(message, images),
    [source],
  );
  const handleSteer = useCallback(
    (message: string, images?: SessionSourceImage[]) => source.sendQueued(message, images),
    [source],
  );
  const handleAbort = useCallback(() => source.abort(), [source]);
  const handleNavigate = useMemo(
    () => (source.navigate ? (entryId: string) => source.navigate?.(entryId) ?? Promise.resolve() : undefined),
    [source],
  );
  const handleModelChange = useCallback(
    (provider: string, modelId: string) => source.selectModel({ provider, modelId }),
    [source],
  );
  const handleThinkingLevelChange = useMemo(
    () =>
      source.selectThinkingLevel ? (level: ThinkingLevelOption) => source.selectThinkingLevel?.(level) : undefined,
    [source],
  );
  const handleCompact = useMemo(
    () =>
      source.compact
        ? async () => {
            await source.compact?.();
          }
        : undefined,
    [source],
  );

  const consumedUsageSendSignalRef = useRef(0);
  useEffect(() => {
    if (usageSendSignal <= consumedUsageSendSignalRef.current) return;
    if (!tabId || !newSessionCwd || !newSessionModel || !takePendingUsageSend || !restorePendingUsageSend) return;
    void deliverPendingUsageSend({
      tabId,
      takePendingSend: takePendingUsageSend,
      restorePendingSend: restorePendingUsageSend,
      send: handleSend,
      onClaimed: () => {
        consumedUsageSendSignalRef.current = usageSendSignal;
      },
    });
  }, [
    usageSendSignal,
    tabId,
    newSessionCwd,
    newSessionModel,
    takePendingUsageSend,
    restorePendingUsageSend,
    handleSend,
  ]);

  const sendPromptHandler = useMemo<PiWorkUiReplyHandler | undefined>(
    () =>
      agentRunning
        ? undefined
        : {
            send: (text) => void handleSend(text),
            fill: (text) => chatInputRef?.current?.replaceAll(text),
          },
    [agentRunning, handleSend, chatInputRef],
  );

  const { pickedChannelId, setPickedChannelId } = useSessionNotifyBinding({
    currentSessionId,
    isActive,
    showToast,
    t,
  });

  useEffect(() => {
    if (!sessionInfo || session?.id !== currentSessionId || sessionInfoReportedRef.current === currentSessionId) return;
    sessionInfoReportedRef.current = currentSessionId;
    onSessionInfoLoaded?.(sessionInfo);
  }, [sessionInfo, onSessionInfoLoaded, session?.id, currentSessionId]);

  const selection = useTextSelection(scrollContainerRef, textSelectionEnabled);
  const streamingStoreIsThinking = useSessionStreaming(source, (snapshot) => snapshot.isThinking);
  const streamingStoreIsBody = useSessionStreaming(
    source,
    (snapshot) => snapshot.isStreaming && isStreamingBodyMessage(snapshot.streamingMessage),
  );
  const streamingStoreIsToolCall = useSessionStreaming(
    source,
    (snapshot) => snapshot.isStreaming && isStreamingToolCallMessage(snapshot.streamingMessage),
  );
  const streamingToolCall = useSessionStreaming(source, (snapshot) =>
    snapshot.isStreaming ? streamingToolCallBlock(snapshot.streamingMessage) : null,
  );
  const streamingStoreIsError = useSessionStreaming(source, (snapshot) =>
    isStreamingErrorMessage(snapshot.streamingMessage),
  );
  const streamingStoreHasContent = useSessionStreaming(source, (snapshot) => snapshot.hasContent);
  const handleQuoteSelection = useCallback(
    (text: string) => {
      chatInputRef?.current?.insertText(`> ${text}\n\n`);
    },
    [chatInputRef],
  );

  useEffect(() => {
    onAgentStatusChange?.({
      running: agentRunning,
      streaming: isStreaming,
      error: error ?? runtimeError,
    });
  }, [agentRunning, isStreaming, error, runtimeError, onAgentStatusChange]);

  const firstUserMessageText = useMemo(() => {
    const first = messages.find((m) => m.role === "user");
    if (!first) return null;
    const content = (first as { content: unknown }).content;
    if (typeof content === "string") {
      const trimmed = content.trim();
      return trimmed || null;
    }
    if (Array.isArray(content)) {
      for (const block of content) {
        if (
          block &&
          typeof block === "object" &&
          (block as { type?: unknown }).type === "text" &&
          typeof (block as { text?: unknown }).text === "string"
        ) {
          const text = (block as { text: string }).text.trim();
          if (text) return text;
        }
      }
    }
    return null;
  }, [messages]);

  const executionReadOnly = sessionExecutionIsCallerOwned({ executionOwnership });

  const frostMaskStyle = getChatBottomFrostMaskStyle();
  const handleOpenFile = useCallback(
    (filePath: string, fileName: string, line?: number) => {
      if (onOpenFile) onOpenFile(filePath, fileName, line);
    },
    [onOpenFile],
  );

  const handleExport = useCallback(
    async (format: SessionExportFormat) => {
      if (!currentSessionId || isExporting) return;
      setIsExporting(true);
      try {
        const params = new URLSearchParams();
        if (activeLeafId) params.set("leafId", activeLeafId);
        if (locale) params.set("locale", locale);
        params.set("format", format);
        const qs = params.toString();
        const url = `/api/sessions/${encodeURIComponent(currentSessionId)}/export${qs ? `?${qs}` : ""}`;
        const res = await fetch(url);
        if (!res.ok) {
          const { error } = (await res.json().catch(() => ({ error: "" }))) as { error?: string };
          throw new Error(error || `status ${res.status}`);
        }
        const blob = await res.blob();
        const cd = res.headers.get("content-disposition") ?? "";
        let filename = `session-${currentSessionId.slice(0, 8)}.${sessionExportExtension(format)}`;
        const mStar = /filename\*=UTF-8''([^;]+)/i.exec(cd);
        if (mStar) {
          try {
            filename = decodeURIComponent(mStar[1]);
          } catch {}
        } else {
          const mPlain = /filename="?([^";]+)"?/i.exec(cd);
          if (mPlain) filename = mPlain[1];
        }
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
        showToast({ kind: "success", message: t("Exported") });
      } catch (error) {
        showToast({
          kind: "error",
          message: `${t("Export failed")}: ${error instanceof Error ? error.message : String(error)}`,
        });
      } finally {
        setIsExporting(false);
      }
    },
    [currentSessionId, activeLeafId, locale, isExporting, showToast, t],
  );

  const userScrolledUpRef = useRef(false);
  const initialScrollDoneRef = useRef(false);
  const scrollFollow = useScrollFollow({
    isActive,
    scrollContainerRef,
    messagesEndRef,
    pausedRef: userScrolledUpRef,
    messageCount: messages.length,
    pendingScrollToBottomRef,
    initialScrollDoneRef,
    onScrollComplete,
  });
  const handledScrollEntryRef = useRef<string | null>(null);
  useEffect(() => {
    if (!scrollToEntryId) {
      handledScrollEntryRef.current = null;
      return;
    }
    if (loading || handledScrollEntryRef.current === scrollToEntryId) return;
    if (!currentSessionId) return;
    handledScrollEntryRef.current = scrollToEntryId;
    void source.navigate?.(scrollToEntryId)?.then(() => scrollFollow.handleEntryNavigated());
  }, [loading, scrollToEntryId, currentSessionId, source, scrollFollow]);

  const handleToBottom = scrollFollow.handleToBottom;
  const reengageScrollFollow = scrollFollow.handleExplicitScroll;

  const handleCompactClick = useCallback(async () => {
    if (!currentSessionId) return;
    if (!handleCompact) return;
    if (agentRunning) {
      showToast({ kind: "error", message: t("Wait for the current turn to end before compacting.") });
      return;
    }
    handleToBottom();
    await handleCompact();
    handleToBottom();
  }, [currentSessionId, agentRunning, handleCompact, handleToBottom, showToast, t]);

  const [modelModalOpen, setModelModalOpen] = useState(false);

  const [collapseNonce, setCollapseNonce] = useState(0);
  const handleCollapseAll = useCallback(() => {
    setCollapseNonce((n) => n + 1);
  }, []);

  const onDrop = useCallback(
    (files: File[]) => {
      chatInputRef?.current?.addImages(files);
    },
    [chatInputRef],
  );

  const dragDropState = useDragDrop(onDrop);
  const isDragOver = dragDrop && dragDropState.isDragOver;
  const handleDragEnter = dragDrop ? dragDropState.handleDragEnter : undefined;
  const handleDragOver = dragDrop ? dragDropState.handleDragOver : undefined;
  const handleDragLeave = dragDrop ? dragDropState.handleDragLeave : undefined;
  const handleDrop = dragDrop ? dragDropState.handleDrop : undefined;

  const timeline = useMemo(
    () => buildChatTimeline({ messages, entryIds, entryTimestamps }),
    [messages, entryIds, entryTimestamps],
  );
  const messageRefs = useRef<(HTMLDivElement | null)[]>([]);
  messageRefs.current = Array(timeline.visibleCount)
    .fill(null)
    .map((_, i) => messageRefs.current[i] ?? null);

  const turnStarts = useMemo(
    () => turnStartVisibleIndices(messages, timeline.visibleIndexOfSession),
    [messages, timeline],
  );
  const [windowStartVisibleIndex, setWindowStartVisibleIndex] = useState<number | null>(null);
  const transcriptWindow = useMemo(
    () =>
      resolveTranscriptWindow({
        visibleCount: timeline.visibleCount,
        turnStartVisibleIndices: turnStarts,
        windowStartVisibleIndex,
      }),
    [timeline.visibleCount, turnStarts, windowStartVisibleIndex],
  );
  const transcriptWindowRef = useRef(transcriptWindow);
  transcriptWindowRef.current = transcriptWindow;
  const prependScrollHeightRef = useRef<number | null>(null);
  const pendingRevealVisibleIndexRef = useRef<number | null>(null);

  const applyJumpScroll = useCallback(
    (visibleIndex: number): boolean => {
      const applied = jumpScrollToRow(messageRefs.current[visibleIndex], scrollContainerRef.current);
      if (applied) reengageScrollFollow();
      return applied;
    },
    [reengageScrollFollow, scrollContainerRef],
  );

  const revealVisibleIndex = useCallback(
    (visibleIndex: number) => {
      if (applyJumpScroll(visibleIndex)) {
        pendingRevealVisibleIndexRef.current = null;
        return;
      }
      pendingRevealVisibleIndexRef.current = visibleIndex;
      setWindowStartVisibleIndex((current) => {
        const window = resolveTranscriptWindow({
          visibleCount: timeline.visibleCount,
          turnStartVisibleIndices: turnStarts,
          windowStartVisibleIndex: current,
        });
        return revealWindowStart(window, turnStarts, visibleIndex) ?? current;
      });
    },
    [applyJumpScroll, timeline.visibleCount, turnStarts],
  );

  useLayoutEffect(() => {
    const pending = pendingRevealVisibleIndexRef.current;
    if (pending === null) return;
    if (!applyJumpScroll(pending)) return;
    pendingRevealVisibleIndexRef.current = null;
  }, [transcriptWindow.startVisibleIndex, applyJumpScroll]);

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    const previousHeight = prependScrollHeightRef.current;
    if (!container || previousHeight === null) return;
    container.scrollTop += prependScrollCorrection(previousHeight, container.scrollHeight);
    prependScrollHeightRef.current = null;
  }, [scrollContainerRef, windowStartVisibleIndex]);

  useEffect(() => {
    setWindowStartVisibleIndex(null);
    pendingRevealVisibleIndexRef.current = null;
    prependScrollHeightRef.current = null;
  }, [currentSessionId]);

  const handleTranscriptScroll = useCallback(() => {
    scrollFollow.handleScroll();
    const container = scrollContainerRef.current;
    if (!container || prependScrollHeightRef.current !== null) return;
    const window = transcriptWindowRef.current;
    if (!decidePrepend(window, container.scrollTop)) return;
    const nextStart = prependWindowStart(window, turnStarts);
    if (nextStart === null) return;
    prependScrollHeightRef.current = container.scrollHeight;
    setWindowStartVisibleIndex(nextStart);
  }, [scrollFollow, scrollContainerRef, turnStarts]);

  const search = useSessionSearch({
    isActive,
    foreground,
    sessionId: session?.id ?? null,
    timeline,
    onNavigate: handleNavigate,
    onRevealVisibleIndex: revealVisibleIndex,
  });

  const toolResultsMap = useMemo(() => {
    const map = indexToolResults(messages);
    for (const [id, partial] of inFlightToolResults) {
      if (!map.has(id)) map.set(id, partial);
    }
    return map;
  }, [messages, inFlightToolResults]);

  const timelineDividers = useMemo(() => {
    return buildTimelineDividers({
      timeline,
      entryIds: entryIds,
      compactionPoints,
      changeMarkers,
      systemPromptChanges,
      modelRetries,
    });
  }, [timeline, entryIds, compactionPoints, changeMarkers, systemPromptChanges, modelRetries]);
  const {
    beforeVisible,
    trailingCompactionPoints,
    trailingChangeMarkers,
    trailingSystemPromptChanges,
    trailingModelRetries,
  } = timelineDividers;
  const liveSystemPromptBatchView = useMemo(() => {
    const persistedIds = new Set(
      systemPromptChanges.flatMap((change) => systemPromptBatchesFromChange(change).map((batch) => batch.id)),
    );
    const items = liveSystemPromptBatches.filter((item) => !persistedIds.has(item.batch.id));
    const byIndex = new Map<number, LiveSystemPromptBatch[]>();
    for (const item of items) {
      const bucket = byIndex.get(item.beforeMessageIndex);
      if (bucket) bucket.push(item);
      else byIndex.set(item.beforeMessageIndex, [item]);
    }
    return { items, byIndex };
  }, [systemPromptChanges, liveSystemPromptBatches]);

  const trailingChangeNodes = trailingChangeMarkers.map((marker) =>
    marker.kind === "model" ? (
      <ChangeDivider
        key={`change-tail-${marker.entryId}`}
        {...marker}
        modelName={modelDisplayName(modelNames, marker.provider, marker.modelId)}
      />
    ) : (
      <ChangeDivider key={`change-tail-${marker.entryId}`} {...marker} />
    ),
  );

  const optimisticCompactionMessageIdx = useMemo(() => {
    if (trailingCompactionPoints.length === 0) return -1;
    const idx = entryIds.length;
    return messages[idx] ? idx : -1;
  }, [entryIds, messages, trailingCompactionPoints]);

  const systemPromptRecords = useMemo(() => systemPromptRecordsByVisible(timelineDividers), [timelineDividers]);

  const modelRetryChainsByVisible = useMemo(() => {
    const persistedIds = new Set(modelRetries.map((retry) => retry.entryId));
    const byVisible = new Map<number, ModelRetryChainView[]>();
    const push = (visibleIndex: number, view: ModelRetryChainView) => {
      const bucket = byVisible.get(visibleIndex);
      if (bucket) bucket.push(view);
      else byVisible.set(visibleIndex, [view]);
    };
    for (const [visibleIndex, records] of modelRetryRecordsByVisible(timelineDividers)) {
      for (const chain of groupModelRetries(records)) {
        const next = timeline.visibleMessages[visibleIndex];
        const failed = next?.role === "assistant" && next.stopReason === "error";
        push(visibleIndex, {
          key: `model-retry-${chain.id}`,
          retry: chain.latest,
          live: false,
          settled: true,
          failed,
          cancelled: !next || next.role !== "assistant",
        });
      }
    }
    const liveItems = liveModelRetries.filter((item) => !persistedIds.has(item.retry.entryId));
    for (const chain of groupLiveModelRetries(liveItems)) {
      push(timeline.visibleIndexOfSession(chain.beforeMessageIndex), {
        key: `model-retry-live-${chain.id}`,
        retry: chain.retry,
        live: true,
        settled: chain.settled,
        failed: false,
        cancelled: false,
      });
    }
    return byVisible;
  }, [modelRetries, liveModelRetries, timeline, timelineDividers]);

  const trailingModelRetryViews = useMemo<ModelRetryChainView[]>(() => {
    return groupModelRetries(trailingModelRetries).map((chain) => ({
      key: `model-retry-tail-${chain.id}`,
      retry: chain.latest,
      live: false,
      settled: true,
      failed: false,
      cancelled: true,
    }));
  }, [trailingModelRetries]);

  const hasCollapsible = useMemo(
    () =>
      messages.some(
        (m) =>
          hasDisplayableProcessMessage(m) ||
          (m.role === "assistant" && (m.content ?? []).some((b) => b.type === "thinking" || b.type === "toolCall")),
      ),
    [messages],
  );
  const collapseAllEnabled = hasCollapsible && !agentRunning;

  const cornerSessionId = session?.id ?? currentSessionId;
  const cornerCwd = session?.cwd ?? cwd ?? null;
  const cwdStatus = useCwdStatus(cornerCwd);
  const subagentSessions = useSubagentSessions(cornerSessionId, subagentRefreshKey);
  const cornerScrollTargets = resolveChatCornerScrollTargets(scrollFollow);
  const cornerControls = visibleChatCornerControls({
    runningJobCount: runningBackgroundJobCount(
      cornerSessionId === null ? [] : (cwdStatus?.jobs[cornerSessionId] ?? []),
    ),
    subagentCount: subagentSessions.tasks.length,
    collapseAllEnabled,
    scrollTargets: cornerScrollTargets,
  });
  const cornerControlNodes: Record<ChatCornerControlId, ReactNode> = {
    jobs: <BackgroundJobsButton sessionId={cornerSessionId} cwd={cornerCwd} />,
    subagents: (
      <SubagentSessionsButton
        parentSessionId={cornerSessionId}
        tasks={subagentSessions.tasks}
        sessions={subagentSessions.sessions}
        loading={subagentSessions.loading}
        error={subagentSessions.error}
        onReload={subagentSessions.reload}
        onOpenSession={onOpenSession}
        modelNames={modelNames}
        modelIcons={modelIcons}
      />
    ),
    collapseAll: (
      <Tooltip content={t("Collapse all")}>
        <ChatCornerControl label={t("Collapse all")} onClick={handleCollapseAll}>
          <ChevronsDownUp size={14} strokeWidth={1.8} aria-hidden="true" />
        </ChatCornerControl>
      </Tooltip>
    ),
    scrollToTop: (
      <Tooltip content={t("Scroll to top")}>
        <ChatCornerControl label={t("Scroll to top")} onClick={scrollFollow.handleToTop}>
          <ChevronUp size={14} strokeWidth={1.8} aria-hidden="true" />
        </ChatCornerControl>
      </Tooltip>
    ),
    scrollToBottom: (
      <Tooltip content={t("Scroll to bottom")}>
        <ChatCornerControl label={t("Scroll to bottom")} onClick={handleToBottom}>
          <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
        </ChatCornerControl>
      </Tooltip>
    ),
  };

  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }
  const liveTurnActive = agentRunning && agentPhase?.kind !== "compacting" && lastUserIdx !== -1;

  const trailingCompactionNodes =
    optimisticCompactionMessageIdx === -1
      ? trailingCompactionPoints.map((point) => <CompactionDivider key={`comp-tail-${point.entryId}`} point={point} />)
      : [];
  const trailingSystemPromptNodes = trailingSystemPromptChanges.flatMap((change) =>
    systemPromptBatchesFromChange(change).map((batch) => (
      <div key={`system-prompt-tail-${batch.id}`} className={liveTurnActive ? "streaming-message-item" : undefined}>
        <SystemPromptBatchBlock batch={batch} spacing={liveTurnActive ? 8 : 16} />
      </div>
    )),
  );
  const trailingNodes = [
    ...trailingCompactionNodes,
    ...trailingChangeNodes,
    ...trailingSystemPromptNodes,
    ...trailingModelRetryViews.map((view) => (
      <ModelRetryRow
        key={view.key}
        retry={view.retry}
        live={view.live}
        settled={view.settled}
        failed={view.failed}
        cancelled={view.cancelled}
        spacing={liveTurnActive ? 8 : 16}
      />
    )),
  ];

  const streamingViewportHeight = useStreamingViewportHeight({
    active: liveTurnActive,
    transcriptRef: scrollContainerRef,
    userMessageRef: lastUserMsgRef,
  });
  const {
    handleResume: handleStreamingScrollResume,
    handleHeightIncrease: handleStreamingHeightIncrease,
    handlePause: pauseScrollFollow,
  } = scrollFollow;
  const {
    maxHeight: streamingViewportMaxHeight,
    recalculate: recalculateStreamingViewportHeight,
    didUserMessageGrow,
  } = streamingViewportHeight;
  const handleStreamingResumeAutoScroll = useCallback(() => {
    handleStreamingScrollResume();
    recalculateStreamingViewportHeight();
  }, [handleStreamingScrollResume, recalculateStreamingViewportHeight]);
  const handleStreamingViewportHeightIncrease = useCallback(
    (heightDelta: number) => {
      if (didUserMessageGrow()) {
        pauseScrollFollow();
      } else {
        handleStreamingHeightIncrease(heightDelta);
      }
      recalculateStreamingViewportHeight();
    },
    [didUserMessageGrow, handleStreamingHeightIncrease, pauseScrollFollow, recalculateStreamingViewportHeight],
  );

  const lastUserTimestamp = lastUserIdx !== -1 ? messages[lastUserIdx]?.timestamp : undefined;
  const [turnStartedAt, setTurnStartedAt] = useState<number | null>(null);
  useEffect(() => {
    if (!agentRunning) {
      setTurnStartedAt(null);
      return;
    }
    setTurnStartedAt((prev) => prev ?? (typeof lastUserTimestamp === "number" ? lastUserTimestamp : Date.now()));
  }, [agentRunning, lastUserTimestamp]);
  const turnElapsedSince = agentPhase?.kind === "compacting" ? null : turnStartedAt;

  const [streamingStartedThisTurn, setStreamingStartedThisTurn] = useState(false);
  useEffect(() => {
    if (!liveTurnActive) {
      setStreamingStartedThisTurn(false);
    } else if (streamingStoreHasContent) {
      setStreamingStartedThisTurn(true);
    }
  }, [liveTurnActive, streamingStoreHasContent]);

  const { highlightEntryId: jumpHighlightEntryId, flash: flashJumpHighlight } = useJumpHighlight();
  const handleScrollToToolCall = useCallback(
    (toolCallId: string) => {
      const idx = timeline.toolCallVisibleIndices.get(toolCallId);
      if (idx === undefined) return;
      revealVisibleIndex(idx);
      const sessionIndex = timeline.sessionIndexOfVisible(idx);
      const entryId = sessionIndex === null ? null : (entryIds[sessionIndex] ?? null);
      flashJumpHighlight(entryId);
    },
    [timeline, entryIds, flashJumpHighlight, revealVisibleIndex],
  );

  useEffect(() => {
    if (!isActive) return;
    setToolCallScrollCallback(handleScrollToToolCall, tabId);
    return () => setToolCallScrollCallback(null, tabId);
  }, [isActive, handleScrollToToolCall, tabId]);

  const isEmptyNew = isNew && messages.length === 0 && !isStreaming && !agentRunning;
  const streamingErrorAlreadyRendered =
    streamingStoreIsError && messages.some((message) => message.role === "assistant" && message.stopReason === "error");
  const isStreamingThinking = isStreaming && streamingStoreIsThinking;
  const turnActivity = isStreamingThinking ? (
    <LoadingState label={t("Thinking...")} variant="dot-pulse" elapsedSince={turnElapsedSince} />
  ) : streamingStoreIsBody ? (
    <LoadingState label={t("Outputting...")} variant="spark" elapsedSince={turnElapsedSince} />
  ) : streamingStoreIsToolCall ? (
    <LoadingState
      label={phaseLabel(
        agentPhase?.kind === "running_tools" && agentPhase.tools.length > 0
          ? agentPhase
          : {
              kind: "running_tools",
              tools: streamingToolCall
                ? [
                    {
                      id: streamingToolCall.toolCallId,
                      name: streamingToolCall.toolName,
                      args: streamingToolCall.input,
                    },
                  ]
                : [],
            },
        t,
      )}
      variant="rotor"
      elapsedSince={turnElapsedSince}
    />
  ) : agentRunning ? (
    <LoadingState
      label={phaseLabel(agentPhase, t)}
      variant={phaseLoaderVariant(agentPhase)}
      elapsedSince={turnElapsedSince}
    />
  ) : null;

  const availableThinkingLevels = displayModelValue
    ? (modelThinkingLevels[`${displayModelValue.provider}:${displayModelValue.modelId}`] ?? null)
    : null;

  const currentThinkingLevelMap = displayModelValue
    ? (modelThinkingLevelMaps[`${displayModelValue.provider}:${displayModelValue.modelId}`] ?? null)
    : null;

  const sessionId = session?.id;

  useEffect(() => {
    readAloudPlayer.stop();
  }, [sessionId]);
  const confirm = useOptionalConfirm();

  const { isAutoNaming, canAutoName, handleAutoName, handleFirstAssistantReady } = useAutoNaming({
    session,
    agentRunning,
    firstUserMessageText,
    showToast,
    confirm,
    t,
    onSessionNameChange,
    onRenameCompleted,
    onFirstAssistantReady,
  });
  const firstAssistantAnnouncer = useMemo(() => createFirstAssistantAnnouncer(), []);
  useEffect(() => {
    if (firstAssistantAnnouncer.next({ sessionId: currentSessionId, messages })) {
      handleFirstAssistantReady();
    }
  }, [firstAssistantAnnouncer, currentSessionId, messages, handleFirstAssistantReady]);
  const headerActions = useMemo(
    () => ({
      onExport: handleExport,
      exportVisible: Boolean(session) && !agentRunning,
      isExporting,
      onAutoName: handleAutoName,
      autoNameVisible: Boolean(session) && !agentRunning,
      canAutoName,
      isAutoNaming,
      onCompact: handleCompactClick,
      compactVisible: Boolean(session) && !agentRunning && Boolean(handleCompact),
      isCompacting: agentPhase?.kind === "compacting",
      compactDisabled: agentRunning,
    }),
    [
      agentRunning,
      handleExport,
      session,
      isExporting,
      handleAutoName,
      canAutoName,
      isAutoNaming,
      handleCompactClick,
      handleCompact,
      agentPhase,
    ],
  );

  useEffect(() => {
    if (!isActive) return;
    setChatHeaderActions(headerActions, tabId);
    return () => setChatHeaderActions(null, tabId);
  }, [isActive, headerActions, tabId]);

  const slashResourceKey = sessionId ?? (newSessionCwd ? `new:${newSessionCwd}` : "none");

  const messageCallMetrics = useSessionCallMetrics(
    currentSessionId,
    `${agentRunning ? "run" : "idle"}:${messages.length}`,
  );

  const turnCallSummaries = useMemo(
    () => summarizeTurnCallMetrics(messages, messageCallMetrics),
    [messages, messageCallMetrics],
  );

  useEffect(() => {
    if (!slashMenu) {
      setSlashResources([]);
      return;
    }
    const controller = new AbortController();
    const params = sessionId
      ? `sessionId=${encodeURIComponent(sessionId)}`
      : newSessionCwd
        ? `cwd=${encodeURIComponent(newSessionCwd)}`
        : "";

    if (!params) {
      setSlashResources([]);
      return;
    }

    const loadSlashResources = async () => {
      try {
        const response = await fetch(`/api/slash-commands?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { commands?: SlashResource[] };
        if (!controller.signal.aborted) setSlashResources(data.commands ?? []);
      } catch (error) {
        if (controller.signal.aborted || (error as { name?: string }).name === "AbortError") return;
        console.error("Failed to load slash commands:", error);
        setSlashResources([]);
      }
    };

    void loadSlashResources();

    return () => controller.abort();
  }, [sessionId, newSessionCwd, slashMenu]);

  const [username, setUsername] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/profile")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: { username?: unknown }) => {
        if (cancelled) return;
        setUsername(typeof d.username === "string" ? d.username : null);
      })
      .catch(() => {
        if (!cancelled) setUsername(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const chatInputElement = (
    <>
      <ChatInput
        ref={chatInputRef}
        voiceInputShortcutActive={isActive && foreground}
        onSend={handleSend}
        onAbort={handleAbort}
        onSteer={agentRunning ? handleSteer : undefined}
        isStreaming={agentRunning}
        sessionBusy={agentRunning}
        model={displayModelValue}
        modelNames={modelNames}
        modelIcons={modelIcons}
        modelList={modelList}
        onModelChange={handleModelChange}
        executionReadOnly={executionReadOnly}
        thinkingLevel={thinkingLevel}
        onThinkingLevelChange={session || isNew ? handleThinkingLevelChange : undefined}
        availableThinkingLevels={availableThinkingLevels}
        thinkingLevelMap={currentThinkingLevelMap}
        suggestedPrompt={suggestedPrompt}
        slashResources={slashResources}
        slashResourceKey={slashResourceKey}
        onSlashAction={(action) => {
          if (action === "new") onNewSessionRequest?.();
          else if (action === "compact") handleCompactClick();
          else if (action === "model") setModelModalOpen(true);
          else if (action === "usage") onUsageRequest?.();
        }}
        onOpenSkillsPanel={onOpenSkillsPanel}
        sessionId={currentSessionId}
        userMessageHistory={userMessageHistory}
        onDraftChange={onDraftChange}
        cwd={cwd ?? null}
        onCwdChange={onCwdChange ?? (() => {})}
        contextUsage={contextUsage}
        sessionStats={sessionStats}
        contextComposition={contextComposition}
        showNotifyPicker={notifyChannels && isEmptyNew}
        notifyChannelId={pickedChannelId}
        onNotifyChannelChange={setPickedChannelId}
        attachFiles={attachFiles}
        voiceInputEnabled={voiceInputEnabled}
        slashMenu={slashMenu}
      />
    </>
  );

  if (loading) {
    return <div className="flex h-full items-center justify-center text-text-muted">{t("Loading session...")}</div>;
  }

  if (error) {
    return <div className="flex h-full items-center justify-center text-red-400">{error}</div>;
  }

  return (
    <AskUserQuestionsRuntimeProvider value={askUserQuestionsRuntime}>
      {askUserQuestionsCards && <style>{ASK_PANEL_STYLES}</style>}
      <div
        className="relative flex h-full flex-col overflow-hidden"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <TextSelectionToolbar state={selection} onQuote={handleQuoteSelection} onHide={selection.hide} />
        {isDragOver && (
          <div className="pointer-events-none absolute inset-0 z-50 flex animate-[drop-zone-in_0.15s_ease_both] items-center justify-center bg-[var(--accent-soft)] backdrop-blur-[1px]">
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              {[0, 0.8, 1.6].map((delay) => (
                <div
                  key={delay}
                  className="absolute h-[720px] w-[720px] rounded-[var(--radius-circle)] border-[1.5px] border-solid border-[var(--accent)] animate-[drop-ripple_2.4s_ease-out_infinite_backwards]"
                  style={{ transformOrigin: "center", animationDelay: `${delay}s` }}
                />
              ))}
            </div>
            <svg
              width="280"
              height="280"
              viewBox="0 0 140 140"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="shadow-[var(--elevation-2)]"
            >
              <rect
                x="28"
                y="44"
                width="84"
                height="60"
                rx="8"
                fill="rgba(37,99,235,0.08)"
                stroke="rgba(37,99,235,0.50)"
                strokeWidth="1.8"
              />
              <path
                d="M36 100 L54 72 L68 88 L80 74 L104 100Z"
                fill="rgba(37,99,235,0.16)"
                stroke="rgba(37,99,235,0.40)"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              <circle
                cx="96"
                cy="58"
                r="8"
                fill="rgba(37,99,235,0.22)"
                stroke="rgba(37,99,235,0.55)"
                strokeWidth="1.6"
              />
              <g stroke="rgba(37,99,235,0.45)" strokeWidth="1.4" strokeLinecap="round">
                <line x1="96" y1="46" x2="96" y2="43" />
                <line x1="96" y1="70" x2="96" y2="73" />
                <line x1="84" y1="58" x2="81" y2="58" />
                <line x1="108" y1="58" x2="111" y2="58" />
                <line x1="87.5" y1="49.5" x2="85.4" y2="47.4" />
                <line x1="104.5" y1="66.5" x2="106.6" y2="68.6" />
                <line x1="104.5" y1="49.5" x2="106.6" y2="47.4" />
                <line x1="87.5" y1="66.5" x2="85.4" y2="68.6" />
              </g>
            </svg>
          </div>
        )}

        {isEmptyNew ? (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4">
            <div className="mb-3 flex flex-col items-center" style={{ fontFamily: "var(--font-mono)" }}>
              <span
                style={{
                  fontSize: 22,
                  color: "var(--text)",
                  fontWeight: 700,
                  letterSpacing: "-0.01em",
                  lineHeight: 1.2,
                }}
              >
                Pi Work
              </span>
              <span style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 8 }}>
                web <span style={{ color: "var(--text)" }}>v{process.env.NEXT_PUBLIC_APP_VERSION ?? "0.0.0"}</span>
                <span style={{ margin: "0 6px", opacity: 0.5 }}>·</span>
                pi <span style={{ color: "var(--text)" }}>v{process.env.NEXT_PUBLIC_PI_VERSION ?? "0.0.0"}</span>
              </span>
              <span
                aria-hidden
                style={{
                  marginTop: 16,
                  fontFamily: "var(--font-sans)",
                  fontSize: 13,
                  fontWeight: 500,
                  color: "var(--text)",
                  lineHeight: 1.5,
                  textAlign: "center",
                  maxWidth: 540,
                  padding: "0 16px",
                }}
              >
                {t("Hi, {name}, what shall we create together today?").replace("{name}", username ?? t("Guest"))}
              </span>
            </div>
            <UsefulTips />
            <div className="relative w-full">{chatInputElement}</div>
          </div>
        ) : (
          <>
            <CollapseNonceProvider value={collapseNonce}>
              <MessageCallMetricsProvider value={messageCallMetrics}>
                <div className="relative flex flex-1 overflow-hidden">
                  <div
                    ref={scrollContainerRef}
                    data-scroll-wide
                    data-streaming-hide-scroll={liveTurnActive || undefined}
                    onScroll={handleTranscriptScroll}
                    onWheel={scrollFollow.handleWheel}
                    onTouchStart={scrollFollow.handleTouchStart}
                    onTouchMove={scrollFollow.handleTouchMove}
                    onTouchEnd={scrollFollow.handleTouchEnd}
                    onTouchCancel={scrollFollow.handleTouchEnd}
                    style={{ overflowAnchor: "none" }}
                    className="chat-transcript relative flex-1 overflow-x-hidden overflow-y-auto px-4 pt-4 pb-20"
                  >
                    <div className="mx-auto max-w-[820px]">
                      {(() => {
                        const renderOne = (
                          idx: number,
                          opts: {
                            messageOverride?: AgentMessage;
                            attachRef?: boolean;
                            showTimestamp?: boolean;
                            keySuffix?: string;
                            inStreamingViewport?: boolean;
                            afterContent?: React.ReactNode;
                            onOpenFile?: (filePath: string, fileName: string, line?: number) => void;
                            readAloud?: boolean;
                            variant?: "answer" | "process";
                            spacing?: number;
                            turnSummary?: TurnCallSummary | null;
                            hideCards?: boolean;
                            cardsOnly?: boolean;
                          } = {},
                        ): React.ReactNode => {
                          const msg = opts.messageOverride ?? messages[idx];
                          const anchorEntryId = branchAnchorEntryId(messages, entryIds, idx) ?? undefined;
                          const isVisible = isVisibleChatMessage(msg);
                          const currentRefIdx =
                            isVisible && opts.attachRef !== false ? timeline.visibleIndexOfSession(idx) : -1;
                          let showTimestamp = opts.showTimestamp ?? false;
                          if (opts.showTimestamp === undefined) {
                            showTimestamp = false;
                            if (msg.role === "assistant") {
                              showTimestamp = true;
                              for (let j = idx + 1; j < messages.length; j++) {
                                const r = messages[j].role;
                                if (r === "user") break;
                                if (r === "assistant") {
                                  showTimestamp = false;
                                  break;
                                }
                              }
                              if (showTimestamp && isStreaming && idx === messages.length - 1) {
                                showTimestamp = false;
                              }
                            }
                          }
                          const key = `${idx}-${opts.keySuffix ?? ""}`;
                          const view = (
                            <MessageView
                              key={key}
                              message={msg}
                              toolResults={toolResultsMap}
                              modelNames={modelNames}
                              modelIcons={modelIcons}
                              entryId={entryIds[idx]}
                              onNavigate={agentRunning ? undefined : handleNavigate}
                              branchAnchorEntryId={agentRunning ? undefined : anchorEntryId}
                              onEditContent={(content) => chatInputRef?.current?.insertIfEmpty(content)}
                              showTimestamp={showTimestamp}
                              keywords={search.keywords}
                              highlightEntryId={jumpHighlightEntryId ?? search.highlightEntryId}
                              isSearchMatch={search.matchedEntryIds.has(entryIds[idx])}
                              afterContent={opts.afterContent}
                              onOpenFile={opts.onOpenFile}
                              cwd={session?.cwd ?? cwd}
                              sessionId={session?.id ?? null}
                              readAloud={opts.readAloud}
                              variant={opts.variant}
                              spacing={opts.spacing}
                              turnSummary={opts.turnSummary}
                              hideCards={opts.hideCards}
                              cardsOnly={opts.cardsOnly}
                              onSendPrompt={sendPromptHandler}
                            />
                          );
                          if (currentRefIdx === -1) return view;
                          return (
                            <div
                              key={key}
                              ref={(el) => {
                                messageRefs.current[currentRefIdx] = el;
                                if (idx === lastUserIdx) {
                                  (lastUserMsgRef as { current: HTMLDivElement | null }).current = el;
                                }
                              }}
                              className={opts.inStreamingViewport ? "streaming-message-item" : undefined}
                            >
                              {view}
                            </div>
                          );
                        };

                        const rendered: React.ReactNode[] = [];
                        const streamingRendered: React.ReactNode[] = [];
                        const systemPromptRecordsAt = (idx: number): readonly SystemPromptChange[] => {
                          if (!isVisibleChatMessage(messages[idx])) return [];
                          return systemPromptRecords.get(timeline.visibleIndexOfSession(idx)) ?? [];
                        };
                        const modelRetryChainsAt = (idx: number): readonly ModelRetryChainView[] => {
                          if (!isVisibleChatMessage(messages[idx])) return [];
                          return modelRetryChainsByVisible.get(timeline.visibleIndexOfSession(idx)) ?? [];
                        };
                        const renderedModelRetryKeys = new Set<string>();
                        const modelRetryNode = (
                          view: ModelRetryChainView,
                          spacing: number,
                          inStreamingViewport: boolean,
                        ) => (
                          <div key={view.key} className={inStreamingViewport ? "streaming-message-item" : undefined}>
                            <ModelRetryRow
                              retry={view.retry}
                              live={view.live}
                              settled={view.settled}
                              failed={view.failed}
                              cancelled={view.cancelled}
                              spacing={spacing}
                            />
                          </div>
                        );
                        const pushModelRetryChains = (
                          target: React.ReactNode[],
                          views: readonly ModelRetryChainView[],
                          spacing: number,
                          inStreamingViewport = false,
                        ) => {
                          for (const view of views) {
                            if (renderedModelRetryKeys.has(view.key)) continue;
                            renderedModelRetryKeys.add(view.key);
                            target.push(modelRetryNode(view, spacing, inStreamingViewport));
                          }
                        };
                        const renderedLiveBatchIds = new Set<string>();
                        const liveBatchNode = (
                          item: LiveSystemPromptBatch,
                          spacing: number,
                          inStreamingViewport: boolean,
                        ) => (
                          <div
                            key={`system-prompt-live-${item.batch.id}`}
                            className={inStreamingViewport ? "streaming-message-item" : undefined}
                          >
                            <SystemPromptBatchBlock batch={item.batch} spacing={spacing} />
                          </div>
                        );
                        const pushLiveBatchesAt = (
                          target: React.ReactNode[],
                          index: number,
                          spacing: number,
                          inStreamingViewport: boolean,
                        ) => {
                          for (const item of liveSystemPromptBatchView.byIndex.get(index) ?? []) {
                            if (renderedLiveBatchIds.has(item.batch.id)) continue;
                            renderedLiveBatchIds.add(item.batch.id);
                            target.push(liveBatchNode(item, spacing, inStreamingViewport));
                          }
                        };
                        const unconsumedLiveBatchByVisible = () => {
                          const byVisible = new Map<number, LiveSystemPromptBatch[]>();
                          for (const item of liveSystemPromptBatchView.items) {
                            if (renderedLiveBatchIds.has(item.batch.id)) continue;
                            const visibleIndex = timeline.visibleIndexOfSession(item.beforeMessageIndex);
                            const bucket = byVisible.get(visibleIndex);
                            if (bucket) bucket.push(item);
                            else byVisible.set(visibleIndex, [item]);
                          }
                          return byVisible;
                        };
                        const pushRemainingAnchoredRecords = (
                          target: React.ReactNode[],
                          spacing: number,
                          inStreamingViewport: boolean,
                        ) => {
                          const liveByVisible = unconsumedLiveBatchByVisible();
                          const retryAnchors: number[] = [];
                          for (const [visibleIndex, views] of modelRetryChainsByVisible) {
                            if (views.some((view) => !renderedModelRetryKeys.has(view.key)))
                              retryAnchors.push(visibleIndex);
                          }
                          for (const record of planRemainingAnchoredRecords({
                            windowStartVisibleIndex,
                            retryAnchors,
                            liveBatchAnchors: [...liveByVisible.keys()],
                          })) {
                            if (record.kind === "live_batch") {
                              for (const item of liveByVisible.get(record.anchorIndex) ?? []) {
                                if (renderedLiveBatchIds.has(item.batch.id)) continue;
                                renderedLiveBatchIds.add(item.batch.id);
                                target.push(liveBatchNode(item, spacing, inStreamingViewport));
                              }
                            } else {
                              pushModelRetryChains(
                                target,
                                modelRetryChainsByVisible.get(record.anchorIndex) ?? [],
                                spacing,
                                inStreamingViewport,
                              );
                            }
                          }
                        };
                        const pushSystemPromptRecords = (
                          target: React.ReactNode[],
                          changes: readonly SystemPromptChange[],
                          spacing: number,
                          inStreamingViewport = false,
                        ) => {
                          for (const change of changes) {
                            for (const batch of systemPromptBatchesFromChange(change)) {
                              target.push(
                                <div
                                  key={`system-prompt-${batch.id}`}
                                  className={inStreamingViewport ? "streaming-message-item" : undefined}
                                >
                                  <SystemPromptBatchBlock batch={batch} spacing={spacing} />
                                </div>,
                              );
                            }
                          }
                        };
                        const maybeDivider = (idx: number): React.ReactNode => {
                          const nodes: React.ReactNode[] = [];
                          const visibleIndex = timeline.visibleIndexOfSession(idx);
                          const { structural } = partitionTimelineDividers(
                            isVisibleChatMessage(messages[idx]) ? beforeVisible.get(visibleIndex) : undefined,
                          );
                          for (const divider of structural) {
                            if (divider.kind === "compaction") {
                              nodes.push(
                                <CompactionDivider key={`comp-${divider.point.entryId}`} point={divider.point} />,
                              );
                            } else {
                              const marker = divider.marker;
                              nodes.push(
                                marker.kind === "model" ? (
                                  <ChangeDivider
                                    key={`change-${marker.entryId}`}
                                    {...marker}
                                    modelName={modelDisplayName(modelNames, marker.provider, marker.modelId)}
                                  />
                                ) : (
                                  <ChangeDivider key={`change-${marker.entryId}`} {...marker} />
                                ),
                              );
                            }
                          }
                          if (idx === optimisticCompactionMessageIdx) {
                            for (const pendingPoint of trailingCompactionPoints) {
                              nodes.push(
                                <CompactionDivider key={`comp-tail-${pendingPoint.entryId}`} point={pendingPoint} />,
                              );
                            }
                          }
                          if (nodes.length === 0) return null;
                          return <Fragment key={`dividers-${idx}`}>{nodes}</Fragment>;
                        };
                        const structuralAt = (idx: number): boolean =>
                          isVisibleChatMessage(messages[idx]) &&
                          partitionTimelineDividers(beforeVisible.get(timeline.visibleIndexOfSession(idx))).structural
                            .length > 0;
                        const retryAt = (idx: number): boolean => modelRetryChainsAt(idx).length > 0;
                        const recordKinds: AnchorAvailability = {
                          structural: structuralAt,
                          system_prompt: (idx: number) => systemPromptRecordsAt(idx).length > 0,
                          live_batch: (idx: number) => (liveSystemPromptBatchView.byIndex.get(idx) ?? []).length > 0,
                          retry: retryAt,
                        };
                        const windowStartVisibleIndex = transcriptWindow.startVisibleIndex;
                        const userAnchorKinds: AnchorAvailability = {
                          structural: recordKinds.structural,
                          system_prompt: recordKinds.system_prompt,
                        };
                        const renderAnchoredRecords = (
                          target: React.ReactNode[],
                          anchorIndex: number,
                          kind: AnchorItemKind,
                          spacing: number,
                          inStreamingViewport: boolean,
                        ) => {
                          if (kind === "structural") {
                            const div = maybeDivider(anchorIndex);
                            if (div) target.push(div);
                          } else if (kind === "live_batch") {
                            pushLiveBatchesAt(target, anchorIndex, spacing, inStreamingViewport);
                          } else if (kind === "system_prompt") {
                            pushSystemPromptRecords(
                              target,
                              systemPromptRecordsAt(anchorIndex),
                              spacing,
                              inStreamingViewport,
                            );
                          } else if (kind === "retry") {
                            pushModelRetryChains(target, modelRetryChainsAt(anchorIndex), spacing, inStreamingViewport);
                          }
                        };
                        const windowStartSessionIndex =
                          timeline.sessionIndexOfVisible(transcriptWindow.startVisibleIndex) ?? 0;
                        for (let idx = windowStartSessionIndex; idx < messages.length;) {
                          const liveAtIdx = liveTurnActive && idx > lastUserIdx;
                          pushLiveBatchesAt(
                            liveAtIdx ? streamingRendered : rendered,
                            idx,
                            liveAtIdx ? 8 : 16,
                            liveAtIdx,
                          );
                          const msg = messages[idx];
                          if (!isGroupAnchor(msg)) {
                            const inStreamingViewport = liveTurnActive && idx > lastUserIdx;
                            const target = inStreamingViewport ? streamingRendered : rendered;
                            const spacing = inStreamingViewport ? 8 : 16;
                            for (const item of planAnchorRange({
                              windowStartVisibleIndex,
                              anchors: [idx],
                              includeMessage: true,
                              availability: recordKinds,
                            }).items) {
                              if (item.kind === "message") target.push(renderOne(idx, { inStreamingViewport }));
                              else
                                renderAnchoredRecords(
                                  target,
                                  item.anchorIndex,
                                  item.kind,
                                  spacing,
                                  inStreamingViewport,
                                );
                            }
                            idx += 1;
                            continue;
                          }

                          const userIdx = idx;
                          const pushUserAnchorRecords = (target: React.ReactNode[], spacing: number) => {
                            for (const item of planAnchorRange({
                              windowStartVisibleIndex,
                              anchors: [userIdx],
                              availability: {
                                structural: recordKinds.structural,
                                system_prompt: recordKinds.system_prompt,
                              },
                            }).items) {
                              renderAnchoredRecords(target, item.anchorIndex, item.kind, spacing, false);
                            }
                          };
                          let endIdx = userIdx + 1;
                          while (endIdx < messages.length && !isGroupAnchor(messages[endIdx])) {
                            endIdx += 1;
                          }

                          const finalAssistantIdx = findFinalAssistantIndex(messages, userIdx, endIdx);
                          if (finalAssistantIdx === -1) {
                            for (let i = userIdx; i < endIdx; i++) {
                              const inStreamingViewport = liveTurnActive && i > lastUserIdx;
                              const spacing = inStreamingViewport ? 8 : i === endIdx - 1 ? 16 : 8;
                              const target = inStreamingViewport ? streamingRendered : rendered;
                              const anchorKinds = i === userIdx ? userAnchorKinds : recordKinds;
                              for (const item of planAnchorRange({
                                windowStartVisibleIndex,
                                anchors: [i],
                                includeMessage: true,
                                availability: anchorKinds,
                              }).items) {
                                if (item.kind === "message") {
                                  target.push(renderOne(i, { inStreamingViewport, spacing }));
                                } else {
                                  renderAnchoredRecords(
                                    target,
                                    item.anchorIndex,
                                    item.kind,
                                    spacing,
                                    inStreamingViewport,
                                  );
                                }
                              }
                            }
                            idx = endIdx;
                            continue;
                          }

                          const processIndices: number[] = [];
                          for (let i = userIdx + 1; i < finalAssistantIdx; i++) processIndices.push(i);

                          const visibleProcessIndices = processIndices.filter((i) =>
                            hasDisplayableProcessMessage(messages[i]),
                          );
                          const processCount = visibleProcessIndices.length;
                          const cardProcessIndices = visibleProcessIndices.filter((i) =>
                            carriesPiWorkUiCard(messages[i]),
                          );
                          const isCurrentTurnInProgress =
                            agentRunning &&
                            agentPhase?.kind !== "compacting" &&
                            userIdx === lastUserIdx &&
                            lastUserIdx !== -1;

                          const renderProcessNode = (i: number, hideCards = false, withDivider = true) => (
                            <Fragment>
                              {withDivider ? maybeDivider(i) : null}
                              {renderOne(i, {
                                keySuffix: "process",
                                variant: "process",
                                hideCards,
                                inStreamingViewport: isCurrentTurnInProgress,
                                spacing: isCurrentTurnInProgress || i < finalAssistantIdx - 1 ? 8 : 16,
                              })}
                            </Fragment>
                          );
                          const structuralIndices = [userIdx, ...processIndices].filter((i) =>
                            isVisibleChatMessage(messages[i]),
                          );
                          if (processCount > 0) {
                            const processItems: { key: string; node: React.ReactNode }[] = [];
                            const pushProcessRetries = (i: number) => {
                              for (const view of modelRetryChainsAt(i)) {
                                if (renderedModelRetryKeys.has(view.key)) continue;
                                renderedModelRetryKeys.add(view.key);
                                processItems.push({
                                  key: view.key,
                                  node: modelRetryNode(view, 8, isCurrentTurnInProgress),
                                });
                              }
                            };
                            pushUserAnchorRecords(rendered, 16);
                            rendered.push(renderOne(userIdx));
                            for (const step of planTurnProcessItems({
                              userIdx,
                              finalAssistantIdx,
                              visibleProcessIndices,
                              structuralIndices,
                            })) {
                              const i = step.index;
                              if (step.kind === "structural") {
                                const div = maybeDivider(i);
                                if (div) processItems.push({ key: `divider-${i}`, node: div });
                              } else if (step.kind === "live_batch") {
                                for (const item of liveSystemPromptBatchView.byIndex.get(i) ?? []) {
                                  if (renderedLiveBatchIds.has(item.batch.id)) continue;
                                  renderedLiveBatchIds.add(item.batch.id);
                                  processItems.push({
                                    key: `system-prompt-live-${item.batch.id}`,
                                    node: liveBatchNode(item, 8, isCurrentTurnInProgress),
                                  });
                                }
                              } else if (step.kind === "system_prompt") {
                                for (const change of systemPromptRecordsAt(i)) {
                                  for (const batch of systemPromptBatchesFromChange(change)) {
                                    processItems.push({
                                      key: `system-prompt-${batch.id}`,
                                      node: (
                                        <div className={isCurrentTurnInProgress ? "streaming-message-item" : undefined}>
                                          <SystemPromptBatchBlock batch={batch} spacing={8} />
                                        </div>
                                      ),
                                    });
                                  }
                                }
                              } else if (step.kind === "process") {
                                processItems.push({
                                  key: `proc-${i}`,
                                  node: renderProcessNode(i, carriesPiWorkUiCard(messages[i]), false),
                                });
                              } else {
                                pushProcessRetries(i);
                              }
                            }
                            if (isCurrentTurnInProgress) {
                              streamingRendered.push(
                                <Fragment key={`process-${userIdx}`}>
                                  {processItems.map((item) => (
                                    <Fragment key={item.key}>{item.node}</Fragment>
                                  ))}
                                </Fragment>,
                              );
                            } else {
                              rendered.push(
                                <ProcessDetailsGroup
                                  key={`process-${userIdx}`}
                                  turnDuration={{
                                    startMs: messages[userIdx].timestamp as number,
                                    endMs: entryTimestamps[finalAssistantIdx],
                                  }}
                                  items={processItems}
                                />,
                              );
                              for (const i of cardProcessIndices) {
                                rendered.push(
                                  <Fragment key={`card-${i}`}>
                                    {renderOne(i, { keySuffix: "cards", cardsOnly: true, attachRef: false })}
                                  </Fragment>,
                                );
                              }
                            }
                            for (const item of planAnchorRange({
                              windowStartVisibleIndex,
                              anchors: [finalAssistantIdx],
                              availability: { structural: recordKinds.structural },
                            }).items) {
                              renderAnchoredRecords(
                                isCurrentTurnInProgress ? streamingRendered : rendered,
                                item.anchorIndex,
                                item.kind,
                                isCurrentTurnInProgress ? 8 : 16,
                                isCurrentTurnInProgress,
                              );
                            }
                          } else {
                            const promptItems: { key: string; node: React.ReactNode }[] = [];
                            for (let i = userIdx; i <= finalAssistantIdx; i++) {
                              for (const item of liveSystemPromptBatchView.byIndex.get(i) ?? []) {
                                if (renderedLiveBatchIds.has(item.batch.id)) continue;
                                renderedLiveBatchIds.add(item.batch.id);
                                promptItems.push({
                                  key: `system-prompt-live-${item.batch.id}`,
                                  node: liveBatchNode(item, 8, isCurrentTurnInProgress),
                                });
                              }
                              for (const change of systemPromptRecordsAt(i)) {
                                for (const item of systemPromptBatchesFromChange(change)) {
                                  promptItems.push({
                                    key: `system-prompt-${item.id}`,
                                    node: (
                                      <div className={isCurrentTurnInProgress ? "streaming-message-item" : undefined}>
                                        <SystemPromptBatchBlock batch={item} spacing={8} />
                                      </div>
                                    ),
                                  });
                                }
                              }
                              for (const view of modelRetryChainsAt(i)) {
                                if (renderedModelRetryKeys.has(view.key)) continue;
                                renderedModelRetryKeys.add(view.key);
                                promptItems.push({
                                  key: view.key,
                                  node: modelRetryNode(view, 8, isCurrentTurnInProgress),
                                });
                              }
                            }
                            pushUserAnchorRecords(rendered, 16);
                            rendered.push(renderOne(userIdx));
                            if (promptItems.length > 0) {
                              if (isCurrentTurnInProgress) {
                                streamingRendered.push(
                                  <Fragment key={`prompt-batches-${userIdx}`}>
                                    {promptItems.map((item) => (
                                      <Fragment key={item.key}>{item.node}</Fragment>
                                    ))}
                                  </Fragment>,
                                );
                              } else {
                                rendered.push(
                                  <ProcessDetailsGroup
                                    key={`prompt-batches-${userIdx}`}
                                    turnDuration={{
                                      startMs: messages[userIdx].timestamp as number,
                                      endMs: entryTimestamps[finalAssistantIdx],
                                    }}
                                    items={promptItems}
                                  />,
                                );
                              }
                            }
                          }

                          const finalTarget = isCurrentTurnInProgress ? streamingRendered : rendered;
                          if (processCount === 0) {
                            for (const item of planAnchorRange({
                              windowStartVisibleIndex,
                              anchors: [finalAssistantIdx],
                              availability: {
                                system_prompt: recordKinds.system_prompt,
                                live_batch: recordKinds.live_batch,
                              },
                            }).items) {
                              renderAnchoredRecords(
                                finalTarget,
                                item.anchorIndex,
                                item.kind,
                                isCurrentTurnInProgress ? 8 : 16,
                                isCurrentTurnInProgress,
                              );
                            }
                          }
                          finalTarget.push(
                            renderOne(finalAssistantIdx, {
                              keySuffix: "answer",
                              variant: isCurrentTurnInProgress ? "process" : "answer",
                              spacing: isCurrentTurnInProgress ? 8 : 16,
                              turnSummary: isCurrentTurnInProgress ? null : (turnCallSummaries.get(userIdx) ?? null),
                              onOpenFile: handleOpenFile,
                              inStreamingViewport: isCurrentTurnInProgress,
                              readAloud: !isCurrentTurnInProgress,
                            }),
                          );

                          idx = endIdx;
                        }
                        pushRemainingAnchoredRecords(
                          liveTurnActive ? streamingRendered : rendered,
                          liveTurnActive ? 8 : 16,
                          liveTurnActive,
                        );
                        return (
                          <>
                            {rendered}
                            {liveTurnActive && (
                              <>
                                {(streamingStartedThisTurn ||
                                  streamingStoreHasContent ||
                                  streamingRendered.length > 0 ||
                                  trailingNodes.length > 0) && (
                                  <StreamingMessageViewport
                                    streaming={source.streaming}
                                    maxHeight={streamingViewportMaxHeight}
                                    userScrollingUpRef={userScrolledUpRef}
                                    onResumeAutoScroll={handleStreamingResumeAutoScroll}
                                    onHeightIncrease={handleStreamingViewportHeightIncrease}
                                  >
                                    {streamingRendered}
                                    {trailingNodes}
                                    {!streamingErrorAlreadyRendered && (
                                      <StreamingBubble
                                        streaming={source.streaming}
                                        toolResults={toolResultsMap}
                                        modelNames={modelNames}
                                        modelIcons={modelIcons}
                                        cwd={session?.cwd ?? cwd}
                                        onOpenFile={handleOpenFile}
                                      />
                                    )}
                                  </StreamingMessageViewport>
                                )}
                              </>
                            )}
                          </>
                        );
                      })()}

                      {!liveTurnActive && !streamingErrorAlreadyRendered && (
                        <StreamingBubble
                          streaming={source.streaming}
                          toolResults={toolResultsMap}
                          modelNames={modelNames}
                          modelIcons={modelIcons}
                          cwd={session?.cwd ?? cwd}
                          onOpenFile={handleOpenFile}
                          sessionId={session?.id ?? null}
                        />
                      )}

                      {!liveTurnActive && trailingNodes}

                      <div ref={messagesEndRef} />
                    </div>
                  </div>

                  <div aria-hidden className="chat-bottom-frost-mask" style={frostMaskStyle} />

                  <div
                    className="pointer-events-none absolute bottom-4 z-10 flex items-center justify-between gap-2"
                    style={{
                      left: "max(16px, calc((100% - 820px) / 2))",
                      right: "max(16px, calc((100% - 820px) / 2))",
                    }}
                  >
                    <div className="flex h-9 min-w-0 items-center">{turnActivity}</div>
                    {cornerControls.length > 0 && (
                      <div className="pointer-events-auto flex items-center gap-1.5">
                        {cornerControls.map((control) => (
                          <Fragment key={control}>{cornerControlNodes[control]}</Fragment>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </MessageCallMetricsProvider>
            </CollapseNonceProvider>

            <div className="relative">
              {session && (
                <SessionSearch
                  sessionId={session.id}
                  visible={search.visible}
                  onJumpTo={search.handleJumpTo}
                  onResultsChange={search.handleResultsChange}
                  onClose={search.handleClose}
                />
              )}
              {chatInputElement}
            </div>
          </>
        )}
        <ModelPickerModal
          open={modelModalOpen}
          model={displayModelValue}
          modelNames={modelNames}
          modelIcons={modelIcons}
          modelList={modelList}
          disabled={agentRunning}
          onModelChange={handleModelChange}
          onClose={() => {
            setModelModalOpen(false);
            chatInputRef?.current?.focus();
          }}
        />
      </div>
    </AskUserQuestionsRuntimeProvider>
  );
}

export function ChatWindow(props: Props) {
  return <ChatWindowContent {...props} />;
}
