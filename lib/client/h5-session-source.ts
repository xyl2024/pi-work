import type { AgentMessage, ToolResultMessage } from "@/lib/shared/types";
import {
  sessionSourceCanSend,
  type SessionPermissionDecision,
  type SessionSource,
  type SessionSourceModelRef,
  type SessionSourceState,
} from "@/lib/shared/session-source";
import type { SessionStreamingReader } from "@/lib/shared/streaming-snapshot";
import {
  createSessionRuntimeState,
  patchSessionRuntimeState,
  type SessionRuntimeState,
} from "@/lib/shared/session-runtime-state";
import {
  reduceSessionInput,
  type SessionEvent,
  type SessionEventEffect,
} from "@/lib/shared/session-events";
import { H5_SESSION_ENDED_EVENT, H5_CONNECTION_LOST_EVENT, type H5SessionEndedFrame, type H5ConnectionLostFrame } from "@/lib/shared/h5-session-frames";
import {
  h5BlockageOf,
  h5NoticeOfError,
  type H5Blockage,
  type H5NoticeKind,
} from "@/lib/shared/h5-blockage";
import type { H5Surface } from "@/lib/shared/h5-surface";
import { H5_PERMISSION_GATE_TIMEOUT_MS } from "@/lib/shared/h5-limits";
import { THINKING_LEVEL_ORDER, type ThinkingLevelOption } from "@/lib/shared/thinking-level-utils";
import type { H5ModelOption, ModelRef } from "@/lib/shared/h5-config";
import {
  createH5ChatHttpAdapter,
  H5RequestError,
  type H5ChatStatus,
  type H5PermissionDecision,
} from "./h5-chat-store";
import { readH5ModelPreference, writeH5ModelPreference } from "./h5-model-preference";
import {
  endStreaming,
  flushStreamingUpdateSync,
  getStreamingSnapshot,
  scheduleStreamingUpdate,
  startStreaming,
  subscribeStreaming,
} from "@/hooks/streamingMessageStore";

export type H5SessionFrame = SessionEvent | H5SessionEndedFrame | H5ConnectionLostFrame;

export interface H5SessionHistory {
  messages: AgentMessage[];
  entryIds: string[];
  sessionId: string | null;
}

export interface H5ModelCatalog {
  modelList: H5ModelOption[];
  current: ModelRef | null;
}

export interface H5SessionPort {
  streamingKey: string;
  surface: H5Surface;
  history(): Promise<H5SessionHistory>;
  status(): Promise<H5ChatStatus>;
  models(): Promise<H5ModelCatalog>;
  bind(sessionId: string): Promise<void>;
  createSession(): Promise<string>;
  prompt(text: string): Promise<void>;
  abort(): Promise<void>;
  setModel(model: ModelRef): Promise<void>;
  resolvePermission(toolCallId: string, decision: H5PermissionDecision): Promise<boolean>;
  subscribeEvents(onFrame: (frame: H5SessionFrame) => void): () => void;
}

export interface H5SessionSource extends SessionSource {
  initialize(): Promise<void>;
  reload(): Promise<void>;
  blockage(): H5Blockage | null;
  dismissBlockage(): void;
  notice(): H5NoticeKind | null;
  dismissNotice(): void;
  denyPendingPermission(): void;
  dispose(): void;
}

export const H5_SESSION_IN_USE = "session_in_use";

export function h5ThinkingLevelOf(surface: H5Surface): ThinkingLevelOption {
  const level = surface.session.thinkingLevel;
  const match = THINKING_LEVEL_ORDER.find((candidate) => candidate === level);
  return match ?? "off";
}

export function h5SessionErrorMessage(caught: unknown): string {
  if (caught instanceof Error && caught.message) return caught.message;
  return "request_failed";
}

function modelNamesOf(models: readonly H5ModelOption[]): Record<string, string> {
  const names: Record<string, string> = {};
  for (const model of models) names[`${model.provider}:${model.modelId}`] = model.name;
  return names;
}

function userMessageHistoryOf(messages: readonly AgentMessage[]): string[] {
  return messages
    .filter((message) => message.role === "user")
    .map((message) => {
      const content = (message as { content: unknown }).content;
      if (typeof content === "string") return content;
      if (!Array.isArray(content)) return "";
      return content
        .flatMap((block) => {
          const typed = block as { type?: string; text?: string };
          return typed?.type === "text" && typeof typed.text === "string" ? [typed.text] : [];
        })
        .join("\n");
    })
    .filter((text) => text.trim().length > 0);
}

function inFlightToolResults(state: SessionRuntimeState): Map<string, ToolResultMessage> {
  const results = new Map<string, ToolResultMessage>();
  for (const [toolCallId, call] of state.inFlightTools) {
    if (call.result) results.set(toolCallId, call.result);
  }
  return results;
}

function messageKey(message: AgentMessage): string {
  try {
    return JSON.stringify(message);
  } catch {
    return `${message.role}:${Math.random()}`;
  }
}

function mergeTranscript(disk: readonly AgentMessage[], live: readonly AgentMessage[]): AgentMessage[] {
  if (live.length === 0) return [...disk];
  const seen = new Set(disk.map(messageKey));
  const merged = [...disk];
  for (const message of live) {
    const key = messageKey(message);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(message);
  }
  return merged;
}

interface PendingPermission {
  toolCallId: string;
  ruleName: string;
  command: string;
}

export function createH5SessionSource(port: H5SessionPort): H5SessionSource {
  const handles = {
    scrollContainer: { current: null as HTMLDivElement | null },
    messagesEnd: { current: null as HTMLDivElement | null },
    lastUserMessage: { current: null as HTMLDivElement | null },
    pendingScrollToUser: { current: false },
  };

  const initialRuntime = (): SessionRuntimeState =>
    createSessionRuntimeState({
      permissionMode: port.surface.session.permissionMode,
      thinkingLevel: h5ThinkingLevelOf(port.surface),
    });

  const listeners = new Set<() => void>();
  let runtime = initialRuntime();
  let sessionId: string | null = null;
  let messages: AgentMessage[] = [];
  let entryIds: string[] = [];
  let loading = true;
  let error: string | null = null;
  let ended = false;
  let endedDismissed = false;
  let bindError: string | null = null;
  let notice: H5NoticeKind | null = null;
  let permissionTimedOut = false;
  let pending: PendingPermission | null = null;
  let queuedFollowUps = 0;
  let model: SessionSourceModelRef | null = null;
  let modelList: H5ModelOption[] = [];
  let permissionTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubscribeEvents: (() => void) | null = null;
  let disposed = false;
  let state: SessionSourceState;

  const buildState = (): SessionSourceState => {
    const transcript = mergeTranscript(messages, runtime.messages);
    return {
      sessionId,
      loading,
      error,
      runtimeError: runtime.runtimeError,
      isNew: sessionId === null,
      sessionInfo: null,
      messages: transcript,
      entryIds,
      entryTimestamps: transcript.map((message) =>
        "timestamp" in message ? message.timestamp : undefined,
      ),
      compactionPoints: [],
      changeMarkers: [],
      inFlightToolResults: inFlightToolResults(runtime),
      activeLeafId: runtime.activeLeafId,
      isStreaming: runtime.agentRunning,
      isRunning: runtime.agentRunning,
      agentPhase: runtime.agentPhase,
      retryInfo: runtime.retryInfo,
      queuedCount: queuedFollowUps,
      ended,
      pendingPermission: pending,
      permissionTimedOut,
      pendingAskUserQuestions: false,
      displayModel: model,
      currentModel: model,
      newSessionModel: null,
      modelList: modelList.map((entry) => ({
        id: entry.modelId,
        name: entry.name,
        provider: entry.provider,
      })),
      modelNames: modelNamesOf(modelList),
      modelIcons: {},
      modelThinkingLevels: {},
      modelThinkingLevelMaps: {},
      thinkingLevel: runtime.thinkingLevel,
      permissionMode: runtime.permissionMode,
      isBackgroundSession: false,
      toolSelection: "all",
      availableTools: [],
      toolsLoading: false,
      toolsError: null,
      userMessageHistory: userMessageHistoryOf(transcript),
      suggestedPrompt: null,
      subagentRefreshKey: runtime.subagentRefreshKey,
      contextUsage: runtime.contextUsage,
      sessionStats: null,
      contextComposition: runtime.contextComposition,
    };
  };

  state = buildState();

  const notify = (): void => {
    state = buildState();
    for (const listener of listeners) listener();
  };

  const clearPermissionTimer = (): void => {
    if (permissionTimer === null) return;
    clearTimeout(permissionTimer);
    permissionTimer = null;
  };

  const askPermission = (request: PendingPermission): void => {
    clearPermissionTimer();
    pending = request;
    permissionTimedOut = false;
    notice = null;
    permissionTimer = setTimeout(() => {
      permissionTimer = null;
      const lapsed = pending;
      pending = null;
      permissionTimedOut = true;
      notify();
      if (lapsed) void port.resolvePermission(lapsed.toolCallId, "deny").catch(() => {});
    }, H5_PERMISSION_GATE_TIMEOUT_MS);
  };

  const applyEffect = (effect: SessionEventEffect): void => {
    switch (effect.kind) {
      case "stream_message":
        startStreaming(port.streamingKey);
        scheduleStreamingUpdate(port.streamingKey, effect.message);
        return;
      case "begin_stream":
        startStreaming(port.streamingKey);
        return;
      case "settle_stream":
        if (effect.message) flushStreamingUpdateSync(port.streamingKey, effect.message);
        endStreaming(port.streamingKey, effect.keepForError);
        return;
      case "end_streaming_view": {
        const snapshot = getStreamingSnapshot(port.streamingKey).streamingMessage;
        endStreaming(
          port.streamingKey,
          snapshot?.role === "assistant" && snapshot.stopReason === "error",
        );
        return;
      }
      case "enqueue_permission_request":
        askPermission({
          toolCallId: effect.toolCallId,
          ruleName: effect.ruleName,
          command: effect.command,
        });
        return;
      case "reload_session_after_turn":
      case "reload_session_after_compaction":
        void reload();
        return;
      default:
        return;
    }
  };

  const handleFrame = (frame: H5SessionFrame): void => {
    if (disposed) return;
    if (frame.type === H5_CONNECTION_LOST_EVENT) {
      if (pending !== null) notice = "connection_lost";
      clearPermissionTimer();
      pending = null;
      permissionTimedOut = false;
      notify();
      return;
    }
    if (frame.type === H5_SESSION_ENDED_EVENT) {
      endStreaming(port.streamingKey);
      clearPermissionTimer();
      pending = null;
      permissionTimedOut = false;
      queuedFollowUps = 0;
      ended = true;
      endedDismissed = false;
      bindError = null;
      runtime = patchSessionRuntimeState(runtime, "agentRunning", false);
      runtime = patchSessionRuntimeState(runtime, "agentPhase", null);
      notify();
      return;
    }
    if (ended) return;
    if (frame.type === "connected") {
      void reload();
      return;
    }
    if (frame.type === "queue_update") {
      queuedFollowUps = frame.followUp.length;
      notify();
      return;
    }
    const reduced = reduceSessionInput(runtime, frame);
    runtime = reduced.state;
    for (const effect of reduced.effects) applyEffect(effect);
    notify();
  };

  const loadHistory = async (): Promise<void> => {
    const history = await port.history();
    messages = Array.isArray(history.messages) ? history.messages : [];
    entryIds = Array.isArray(history.entryIds) ? history.entryIds : [];
    if (history.sessionId) sessionId = history.sessionId;
  };

  const applyStatus = (status: H5ChatStatus): void => {
    if (status.sessionId) sessionId = status.sessionId;
    runtime = patchSessionRuntimeState(runtime, "agentRunning", status.running);
    runtime = patchSessionRuntimeState(runtime, "agentPhase", (previous) =>
      status.running ? previous : null,
    );
    queuedFollowUps = status.queuedFollowUps;
  };

  const loadModels = async (): Promise<void> => {
    const catalog = await port.models();
    modelList = catalog.modelList ?? [];
    if (!model) model = catalog.current ?? null;
  };

  const reload = async (): Promise<void> => {
    try {
      await loadHistory();
      applyStatus(await port.status());
      error = null;
    } catch (caught) {
      error = h5SessionErrorMessage(caught);
    }
    notify();
  };

  const initialize = async (): Promise<void> => {
    loading = true;
    notify();
    try {
      await loadModels();
      await loadHistory();
      applyStatus(await port.status());
      error = null;
    } catch (caught) {
      error = h5SessionErrorMessage(caught);
    }
    loading = false;
    notify();
    if (unsubscribeEvents === null) unsubscribeEvents = port.subscribeEvents(handleFrame);
  };

  const send = async (text: string): Promise<boolean> => {
    if (!sessionSourceCanSend(state)) return false;
    try {
      await port.prompt(text);
    } catch (caught) {
      const code = h5SessionErrorMessage(caught);
      const asNotice = h5NoticeOfError(code);
      if (asNotice) {
        notice = asNotice;
      } else {
        error = code;
      }
      notify();
      return false;
    }
    error = null;
    notice = null;
    runtime = patchSessionRuntimeState(runtime, "agentRunning", true);
    runtime = patchSessionRuntimeState(runtime, "agentPhase", { kind: "waiting_model" });
    notify();
    void reload();
    return true;
  };

  const resetConversation = (): void => {
    const hadPending = pending !== null;
    clearPermissionTimer();
    pending = null;
    permissionTimedOut = false;
    queuedFollowUps = 0;
    endedDismissed = false;
    bindError = null;
    notice = hadPending ? "permission_stale" : null;
    endStreaming(port.streamingKey);
    runtime = initialRuntime();
  };

  const switchSession = async (nextSessionId: string): Promise<void> => {
    if (ended) return;
    if (nextSessionId === sessionId) return;
    try {
      await port.bind(nextSessionId);
    } catch (caught) {
      bindError = h5SessionErrorMessage(caught);
      notify();
      return;
    }
    resetConversation();
    sessionId = nextSessionId;
    messages = [];
    entryIds = [];
    error = null;
    notify();
    await reload();
  };

  const createSession = async (): Promise<void> => {
    try {
      const created = await port.createSession();
      resetConversation();
      ended = false;
      sessionId = created;
      messages = [];
      entryIds = [];
      error = null;
    } catch (caught) {
      const code = h5SessionErrorMessage(caught);
      const asNotice = h5NoticeOfError(code);
      if (asNotice) {
        notice = asNotice;
      } else {
        error = code;
      }
    }
    notify();
    await reload();
  };

  const streaming: SessionStreamingReader = {
    subscribe: (listener) => subscribeStreaming(port.streamingKey, listener),
    getSnapshot: () => getStreamingSnapshot(port.streamingKey),
  };

  return {
    handles,
    streaming,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    initialize,
    reload,
    send,
    blockage: () => h5BlockageOf({ ended: ended && !endedDismissed, bindError }),
    dismissBlockage: () => {
      endedDismissed = true;
      bindError = null;
      notify();
    },
    notice: () => notice,
    dismissNotice: () => {
      notice = null;
      notify();
    },
    denyPendingPermission: () => {
      const lapsed = pending;
      if (lapsed === null) return;
      clearPermissionTimer();
      pending = null;
      permissionTimedOut = false;
      notify();
      void port.resolvePermission(lapsed.toolCallId, "deny").catch(() => {});
    },
    sendQueued: async (text) => {
      if (ended) return;
      try {
        await port.prompt(text);
        notice = null;
      } catch (caught) {
        const code = h5SessionErrorMessage(caught);
        const asNotice = h5NoticeOfError(code);
        if (asNotice) {
          notice = asNotice;
        } else {
          error = code;
        }
        notify();
      }
    },
    abort: async () => {
      try {
        await port.abort();
      } catch (caught) {
        error = h5SessionErrorMessage(caught);
        notify();
      }
    },
    respondPermission: async (toolCallId: string, decision: SessionPermissionDecision) => {
      clearPermissionTimer();
      pending = null;
      permissionTimedOut = false;
      notify();
      try {
        const resolved = await port.resolvePermission(
          toolCallId,
          decision === "deny" ? "deny" : "allow_once",
        );
        if (!resolved) {
          notice = "permission_stale";
          notify();
        }
      } catch (caught) {
        error = h5SessionErrorMessage(caught);
        notify();
      }
    },
    selectModel: async (next) => {
      model = next;
      notify();
      try {
        await port.setModel(next);
      } catch (caught) {
        error = h5SessionErrorMessage(caught);
        notify();
      }
    },
    selectThinkingLevel: async () => {},
    selectTools: async () => {},
    ensureTools: async () => {},
    setPermissionMode: async () => {},
    navigate: async () => {},
    compact: async () => {},
    switchSession,
    createSession,
    dispose: () => {
      disposed = true;
      clearPermissionTimer();
      unsubscribeEvents?.();
      unsubscribeEvents = null;
      endStreaming(port.streamingKey);
    },
  };
}

const SSE_RETRY_MS = 2500;

function h5BasePath(slug: string): string {
  return `/api/h5/${encodeURIComponent(slug)}`;
}

async function responseErrorCode(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error) return body.error;
  } catch {
  }
  return `http_${res.status}`;
}

export interface H5HttpSessionPortOptions {
  slug: string;
  instanceId: string;
  surface: H5Surface;
  fetcher?: typeof fetch;
  streamFactory?: (url: string) => EventSource;
}

export function createH5HttpSessionPort(options: H5HttpSessionPortOptions): H5SessionPort {
  const { slug, instanceId, surface } = options;
  const fetcher = options.fetcher ?? fetch;
  const createStream = options.streamFactory ?? ((url: string) => new EventSource(url));
  const base = h5BasePath(slug);
  const instanceQuery = `instance=${encodeURIComponent(instanceId)}`;
  const chat = createH5ChatHttpAdapter(slug);

  let boundSessionId: string | null = null;
  let onFrame: ((frame: H5SessionFrame) => void) | null = null;
  let stream: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const openStream = (): void => {
    if (closed || onFrame === null || boundSessionId === null) return;
    if (stream !== null) return;
    const source = createStream(`${base}/events?${instanceQuery}`);
    stream = source;
    source.onmessage = (message) => {
      let frame: unknown;
      try {
        frame = JSON.parse(message.data);
      } catch {
        return;
      }
      if (frame && typeof frame === "object" && typeof (frame as { type?: unknown }).type === "string") {
        onFrame?.(frame as H5SessionFrame);
      }
    };
    source.onerror = () => {
      source.close();
      if (stream === source) stream = null;
      if (closed) return;
      onFrame?.({ type: H5_CONNECTION_LOST_EVENT });
      retryTimer = setTimeout(() => void reconnect(), SSE_RETRY_MS);
    };
  };

  const bindSession = async (sessionId: string): Promise<void> => {
    const res = await fetcher(`${base}/bind`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instance: instanceId, sessionId }),
    });
    if (!res.ok) throw new Error(await responseErrorCode(res));
    const body = (await res.json()) as { sessionId?: string };
    boundSessionId = body.sessionId ?? sessionId;
    openStream();
  };

  const reconnect = async (): Promise<void> => {
    if (closed) return;
    const sessionId = boundSessionId;
    if (sessionId === null) return;
    try {
      await bindSession(sessionId);
    } catch {
      onFrame?.({ type: H5_CONNECTION_LOST_EVENT });
    }
  };

  return {
    streamingKey: instanceId,
    surface,
    async history() {
      const res = await fetcher(`${base}/session?${instanceQuery}`, { cache: "no-store" });
      if (!res.ok) throw new Error(await responseErrorCode(res));
      const body = (await res.json()) as H5SessionHistory;
      if (body.sessionId) boundSessionId = body.sessionId;
      return {
        messages: Array.isArray(body.messages) ? body.messages : [],
        entryIds: Array.isArray(body.entryIds) ? body.entryIds : [],
        sessionId: body.sessionId ?? null,
      };
    },
    async status() {
      const status = await chat.status(instanceId);
      if (status.sessionId) {
        boundSessionId = status.sessionId;
        openStream();
      }
      return status;
    },
    async models() {
      const res = await fetcher(`${base}/models`, { cache: "no-store" });
      if (!res.ok) throw new Error(await responseErrorCode(res));
      const catalog = (await res.json()) as H5ModelCatalog;
      const modelList = Array.isArray(catalog.modelList) ? catalog.modelList : [];
      const preferred = readH5ModelPreference(slug);
      const allowed =
        preferred && modelList.some((entry) => entry.provider === preferred.provider && entry.modelId === preferred.modelId)
          ? preferred
          : null;
      return { modelList, current: allowed ?? catalog.current ?? null };
    },
    bind: bindSession,
    async createSession() {
      const res = await fetcher(`${base}/new`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ instance: instanceId }),
      });
      if (!res.ok) throw new Error(await responseErrorCode(res));
      const body = (await res.json()) as { sessionId?: string };
      if (!body.sessionId) throw new Error("session_start_failed");
      boundSessionId = body.sessionId;
      openStream();
      return body.sessionId;
    },
    prompt: (text) => chat.prompt(instanceId, text),
    abort: () => chat.abort(instanceId),
    async setModel(model) {
      await chat.setModel(instanceId, model);
      writeH5ModelPreference(slug, model);
    },
    async resolvePermission(toolCallId, decision) {
      try {
        return await chat.permission(instanceId, toolCallId, decision);
      } catch (caught) {
        if (caught instanceof H5RequestError && caught.code === "not_found") return false;
        throw caught;
      }
    },
    subscribeEvents(listener) {
      onFrame = listener;
      closed = false;
      openStream();
      return () => {
        closed = true;
        onFrame = null;
        if (retryTimer !== null) clearTimeout(retryTimer);
        retryTimer = null;
        stream?.close();
        stream = null;
      };
    },
  };
}
