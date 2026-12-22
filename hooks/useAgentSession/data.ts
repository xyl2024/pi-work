import { useCallback } from "react";
import type { AgentMessage, ChangeMarker, CompactionPoint, SystemPromptChange } from "@/lib/shared/types";
import { adoptDiskTranscript } from "@/lib/shared/session-runtime-state";
import {
  pickClosestAvailableThinkingLevel,
  pickHighestAvailableThinkingLevel,
} from "@/lib/shared/thinking-level-utils";
import type { SessionRuntimeInput } from "@/lib/shared/session-events";
import type { AskUserQuestionsCardState } from "@/lib/shared/ask-user-questions-session";
import type { LiveSystemPromptBatch } from "@/lib/shared/system-prompt-batches";
import type { LiveModelRetry, ModelRetry } from "@/lib/shared/model-retry";
import type {
  AgentRuntimeState,
  LoadContextRef,
  RuntimeStateRef,
  SessionData,
  SessionIdRef,
  StateSetter,
  ThinkingLevelOption,
} from "./types";

type UseAgentSessionDataOptions = {
  sessionIdRef: SessionIdRef;
  modelThinkingLevels: Record<string, string[]>;
  setData: StateSetter<SessionData | null>;
  setActiveLeafId: StateSetter<string | null>;
  setMessages: StateSetter<AgentMessage[]>;
  setEntryIds: StateSetter<string[]>;
  setEntryTimestamps: StateSetter<(number | undefined)[]>;
  setCompactionPoints: StateSetter<CompactionPoint[]>;
  setChangeMarkers: StateSetter<ChangeMarker[]>;
  setSystemPromptChanges: StateSetter<SystemPromptChange[]>;
  setLiveSystemPromptBatches: StateSetter<LiveSystemPromptBatch[]>;
  setModelRetries: StateSetter<ModelRetry[]>;
  setLiveModelRetries: StateSetter<LiveModelRetry[]>;
  setAskUserQuestions: (
    sessionId: string,
    cards: AskUserQuestionsCardState[],
    latestUserMessageAt: number | null,
  ) => void;
  setCurrentModelOverride: StateSetter<{ provider: string; modelId: string } | null>;
  setThinkingLevel: StateSetter<ThinkingLevelOption>;
  applyRuntimeInput: (input: SessionRuntimeInput) => void;
  setLoading: StateSetter<boolean>;
  setError: StateSetter<string | null>;
  onSessionLoaded: () => void;
  loadContextRef: LoadContextRef;
  refreshAgentRuntimeStateRef: RuntimeStateRef;
  assistantSession?: boolean;
};

function latestUserMessageTimestamp(
  messages: readonly AgentMessage[],
  timestamps: readonly (number | undefined)[],
): number | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role !== "user") continue;
    return timestamps[i] ?? null;
  }
  return null;
}

export function useAgentSessionData(options: UseAgentSessionDataOptions) {
  const {
    sessionIdRef,
    modelThinkingLevels,
    setData,
    setActiveLeafId,
    setMessages,
    setEntryIds,
    setEntryTimestamps,
    setCompactionPoints,
    setChangeMarkers,
    setSystemPromptChanges,
    setLiveSystemPromptBatches,
    setModelRetries,
    setLiveModelRetries,
    setAskUserQuestions,
    setCurrentModelOverride,
    setThinkingLevel,
    applyRuntimeInput,
    setLoading,
    setError,
    onSessionLoaded,
    loadContextRef,
    refreshAgentRuntimeStateRef,
    assistantSession = false,
  } = options;

  const loadSession = useCallback(
    async (sid: string, showLoading = false, includeState = false) => {
      try {
        if (showLoading) setLoading(true);
        const url = includeState
          ? `/api/sessions/${encodeURIComponent(sid)}?includeState${assistantSession ? "&assistant=1" : ""}`
          : `/api/sessions/${encodeURIComponent(sid)}`;
        const res = await fetch(url);
        if (res.status === 404) {
          if (showLoading) {
            setData(null);
            setActiveLeafId(null);
            setMessages([]);
            setError(null);
          }
          return null;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = (await res.json()) as SessionData & { agentState?: AgentRuntimeState };
        setData(d);
        onSessionLoaded();
        setActiveLeafId(d.leafId);
        setMessages((previous) => adoptDiskTranscript(previous, d.context.messages));
        setEntryIds(d.context.entryIds ?? []);
        setEntryTimestamps(d.context.entryTimestamps ?? []);
        setCompactionPoints(d.context.compactionPoints ?? []);
        setChangeMarkers(d.context.changeMarkers ?? []);
        setSystemPromptChanges(d.context.systemPromptChanges ?? []);
        setLiveSystemPromptBatches([]);
        setModelRetries(d.context.modelRetries ?? []);
        setLiveModelRetries([]);
        setAskUserQuestions(
          d.sessionId,
          d.context.askUserQuestions ?? [],
          latestUserMessageTimestamp(d.context.messages, d.context.entryTimestamps ?? []),
        );
        setCurrentModelOverride(null);
        setError(null);
        const migrateLegacyAuto = (raw: string | undefined): ThinkingLevelOption | null => {
          if (typeof raw !== "string") return null;
          if (raw !== "auto") return raw as ThinkingLevelOption;
          const modelKey = d.context.model ? `${d.context.model.provider}:${d.context.model.modelId}` : null;
          const available = modelKey ? (modelThinkingLevels[modelKey] ?? null) : null;
          return pickHighestAvailableThinkingLevel(available);
        };

        const liveLevel = d.agentState?.state?.thinkingLevel;
        const fileLevel = d.context.thinkingLevel && d.context.thinkingLevel !== "off" ? d.context.thinkingLevel : null;
        const migrated = migrateLegacyAuto(liveLevel ?? fileLevel ?? undefined);
        if (migrated !== null) {
          const modelKey = d.context.model ? `${d.context.model.provider}:${d.context.model.modelId}` : null;
          const avail = modelKey ? (modelThinkingLevels[modelKey] ?? null) : null;
          setThinkingLevel(avail && avail.length > 0 ? pickClosestAvailableThinkingLevel(migrated, avail) : migrated);
        }

        return d.agentState ?? null;
      } catch (e) {
        setError(String(e));
        return null;
      } finally {
        if (showLoading) setLoading(false);
      }
    },
    [
      assistantSession,
      modelThinkingLevels,
      onSessionLoaded,
      setActiveLeafId,
      setAskUserQuestions,
      setChangeMarkers,
      setCompactionPoints,
      setSystemPromptChanges,
      setLiveSystemPromptBatches,
      setModelRetries,
      setLiveModelRetries,
      setCurrentModelOverride,
      setData,
      setEntryIds,
      setEntryTimestamps,
      setError,
      setLoading,
      setMessages,
      setThinkingLevel,
    ],
  );

  const loadContext = useCallback(
    async (sid: string, leafId: string | null) => {
      try {
        const url = leafId
          ? `/api/sessions/${encodeURIComponent(sid)}/context?leafId=${encodeURIComponent(leafId)}`
          : `/api/sessions/${encodeURIComponent(sid)}/context`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = (await res.json()) as {
          context: {
            messages: AgentMessage[];
            entryIds: string[];
            entryTimestamps?: (number | undefined)[];
            compactionPoints?: CompactionPoint[];
            changeMarkers?: ChangeMarker[];
            systemPromptChanges?: SystemPromptChange[];
            modelRetries?: ModelRetry[];
            askUserQuestions?: AskUserQuestionsCardState[];
          };
        };
        setMessages((previous) =>
          leafId === null ? adoptDiskTranscript(previous, d.context.messages) : d.context.messages,
        );
        setEntryIds(d.context.entryIds ?? []);
        setEntryTimestamps(d.context.entryTimestamps ?? []);
        setCompactionPoints(d.context.compactionPoints ?? []);
        setChangeMarkers(d.context.changeMarkers ?? []);
        setSystemPromptChanges(d.context.systemPromptChanges ?? []);
        setLiveSystemPromptBatches([]);
        setModelRetries(d.context.modelRetries ?? []);
        setLiveModelRetries([]);
        setAskUserQuestions(
          sid,
          d.context.askUserQuestions ?? [],
          latestUserMessageTimestamp(d.context.messages, d.context.entryTimestamps ?? []),
        );
      } catch (e) {
        console.error("Failed to load context:", e);
      }
    },
    [
      setAskUserQuestions,
      setChangeMarkers,
      setCompactionPoints,
      setSystemPromptChanges,
      setLiveSystemPromptBatches,
      setModelRetries,
      setLiveModelRetries,
      setEntryIds,
      setEntryTimestamps,
      setMessages,
    ],
  );

  const refreshAgentRuntimeState = useCallback(
    async (sid = sessionIdRef.current) => {
      if (!sid) return null;
      const res = await fetch(`/api/agent/${encodeURIComponent(sid)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const snapshot = (await res.json()) as AgentRuntimeState;
      applyRuntimeInput({ type: "client_snapshot", snapshot });
      return snapshot;
    },
    [applyRuntimeInput, sessionIdRef],
  );

  loadContextRef.current = loadContext;
  refreshAgentRuntimeStateRef.current = refreshAgentRuntimeState;

  return {
    loadSession,
    loadContext,
    loadContextRef,
    refreshAgentRuntimeState,
    refreshAgentRuntimeStateRef,
  };
}
