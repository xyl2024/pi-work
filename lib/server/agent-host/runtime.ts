import type {
  AgentHostCommand,
  AgentHostOpenSessionRequest,
  AgentHostSessionSnapshot,
} from "../../shared/agent-host-protocol";
import type {
  SessionRuntime,
  SessionRuntimeBackgroundWork,
  SessionRuntimeGates,
  SessionRuntimeListener,
  SessionRuntimeModel,
  SessionRuntimeSendOptions,
  SessionRuntimeSuggestion,
} from "../../shared/session-runtime";
import type { ContextUsage } from "../../shared/session-runtime-state";
import type { SessionEvent } from "../../shared/session-events";
import type { AgentMessage, ToolSelection } from "../../shared/types";
import {
  DEFAULT_PERMISSION_MODE,
  isBackgroundSessionSource,
  type SessionPermissionMode,
} from "../../shared/permission-mode";
import { createLogger } from "../logger";
import type { AgentHostLink } from "./link";
import { getAgentHostSupervisor } from "./supervisor";

const log = createLogger("agent-host-runtime");

export interface AgentHostRuntimeInit {
  request: AgentHostOpenSessionRequest;
  link?: AgentHostLink;
  idPrefix?: string;
}

export interface AgentHostSessionRuntime extends SessionRuntime {
  ready(): Promise<AgentHostSessionSnapshot>;
  readonly droppedEvents: number;
}

interface PendingRequest {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

export function createAgentHostRuntime(init: AgentHostRuntimeInit): AgentHostSessionRuntime {
  const { request } = init;
  const link = init.link ?? getAgentHostSupervisor().link();
  const sessionId = request.sessionId;
  const idPrefix = init.idPrefix ?? `${sessionId}:${Math.random().toString(36).slice(2, 10)}`;

  const pending = new Map<string, PendingRequest>();
  const listeners = new Set<SessionRuntimeListener>();
  const destroyCallbacks = new Set<() => void>();

  let requestCounter = 0;
  let alive = true;
  let running = false;
  let compacting = false;
  let contextUsage: ContextUsage | undefined;
  let toolSelection: ToolSelection = request.toolNames ?? "all";
  let permissionMode: SessionPermissionMode = request.options?.permissionMode ?? DEFAULT_PERMISSION_MODE;
  let model: SessionRuntimeModel | null = null;
  let systemPrompt = "";
  let lastAssistant: AgentMessage | null = null;
  let background = isBackgroundSessionSource(request.source ?? "user");
  let droppedEvents = 0;

  const gates: SessionRuntimeGates = {
    clearSessionMemo() {},
    invalidatePermissions() {},
  };

  const emitLocal = (event: SessionEvent): void => {
    if (!alive) return;
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
      }
    }
  };

  const settleAllPending = (error: Error): void => {
    for (const [id, entry] of pending) {
      pending.delete(id);
      entry.reject(error);
    }
  };

  const markGone = (reason: string): void => {
    if (!alive) return;
    alive = false;
    running = false;
    compacting = false;
    settleAllPending(new Error(reason));
    listeners.clear();
    for (const callback of [...destroyCallbacks]) {
      try {
        callback();
      } catch (error) {
        log.warn("agent host runtime destroy callback failed", { sessionId, error: String(error) });
      }
    }
    destroyCallbacks.clear();
  };

  const requestCommand = (command: AgentHostCommand): Promise<unknown> => {
    if (!alive) return Promise.reject(new Error(`Session runtime is gone: ${sessionId}`));
    const id = `${idPrefix}:${++requestCounter}`;
    return new Promise<unknown>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      link.send({ type: "command", id, command });
    });
  };

  const adoptSnapshot = (snapshot: AgentHostSessionSnapshot): void => {
    toolSelection = snapshot.toolSelection;
    permissionMode = snapshot.permissionMode;
    model = snapshot.model;
    systemPrompt = snapshot.systemPrompt ?? systemPrompt;
    running = snapshot.isRunning;
    compacting = snapshot.isCompacting;
    contextUsage = snapshot.contextUsage;
    background = snapshot.isBackgroundSession;
  };

  const stop = link.onFrame((frame) => {
    if (frame.type === "response") {
      const entry = pending.get(frame.id);
      if (!entry) return;
      pending.delete(frame.id);
      if (frame.ok) entry.resolve(frame.result ?? null);
      else entry.reject(new Error(frame.error?.message ?? "agent host command failed"));
      return;
    }
    if (frame.type !== "event" || frame.sessionId !== sessionId) return;
    if (frame.state) {
      running = frame.state.isRunning;
      compacting = frame.state.isCompacting;
      contextUsage = frame.state.contextUsage;
    }
    if (frame.event.type === "message_end") {
      const message = frame.event.message as AgentMessage | undefined;
      if (message && typeof message === "object" && message.role === "assistant") {
        lastAssistant = message;
      }
    }
    if (!alive) {
      droppedEvents += 1;
      return;
    }
    emitLocal(frame.event);
  });

  const stopClose = link.onClose(() => {
    markGone("agent host link closed");
  });

  const opened = (async (): Promise<AgentHostSessionSnapshot> => {
    const snapshot = await requestCommand({ kind: "open_session", request }) as AgentHostSessionSnapshot;
    adoptSnapshot(snapshot);
    try {
      await requestCommand({ kind: "subscribe", sessionId });
    } catch (error) {
      log.warn("agent host subscribe failed", { sessionId, error: String(error) });
    }
    return snapshot;
  })();
  opened.catch(() => {});

  const runtime: AgentHostSessionRuntime = {
    sessionId,
    sessionFile: request.sessionFile ?? "",
    gates,
    get toolSelection() {
      return toolSelection;
    },
    get permissionMode() {
      return permissionMode;
    },
    get isBackgroundSession() {
      return background;
    },
    get model() {
      return model;
    },
    source: request.source ?? "user",

    isAlive() {
      return alive;
    },
    isRunning() {
      return running;
    },
    isCompacting() {
      return compacting;
    },
    getContextUsage() {
      return contextUsage;
    },
    lastAssistantMessage() {
      return lastAssistant;
    },
    effectiveSystemPrompt() {
      return systemPrompt;
    },
    appendSessionInfo(name: string) {
      void requestCommand({ kind: "send", sessionId, command: { type: "append_session_info", name } }).catch((error: unknown) => {
        log.warn("append session info forwarded to the agent host failed", { sessionId, error: String(error) });
      });
    },
    appendCustomEntry(customType: string, data?: unknown) {
      void requestCommand({ kind: "send", sessionId, command: { type: "append_custom_entry", customType, data } }).catch((error: unknown) => {
        log.warn("append custom entry forwarded to the agent host failed", { sessionId, error: String(error) });
      });
    },
    async backgroundWork() {
      await opened;
      return await requestCommand({ kind: "work_status", sessionId }) as SessionRuntimeBackgroundWork;
    },

    setToolSelection(selection: unknown) {
      if (selection === "all") toolSelection = "all";
      else if (Array.isArray(selection) && selection.every((name) => typeof name === "string")) {
        toolSelection = [...(selection as string[])];
      }
    },
    applyTransientPermissionMode(mode: SessionPermissionMode) {
      if (permissionMode === mode) return;
      permissionMode = mode;
      emitLocal({ type: "permission_mode_changed", mode });
    },
    emitSuggestion(publication: SessionRuntimeSuggestion) {
      emitLocal({ type: "suggested_prompt", ...publication });
    },
    emitTreeUpdate() {},

    onEvent(listener: SessionRuntimeListener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onDestroy(callback: () => void) {
      if (!alive) return () => {};
      destroyCallbacks.add(callback);
      return () => {
        destroyCallbacks.delete(callback);
      };
    },
    snapshotPendingGates() {
      return [];
    },

    async send(command: Record<string, unknown>, options?: SessionRuntimeSendOptions) {
      await opened;
      const result = await requestCommand({ kind: "send", sessionId, command, ...(options ? { options } : {}) });
      if (command.type === "get_state" && result && typeof result === "object") {
        const state = result as { systemPrompt?: unknown; model?: unknown; contextUsage?: unknown };
        if (typeof state.systemPrompt === "string") systemPrompt = state.systemPrompt;
        if (state.model && typeof state.model === "object") model = state.model as SessionRuntimeModel;
      }
      return result;
    },
    destroy() {
      if (!alive) return;
      link.send({ type: "command", id: `${idPrefix}:close`, command: { kind: "close_session", sessionId } });
      markGone(`Session runtime destroyed: ${sessionId}`);
      stop();
      stopClose();
    },

    ready() {
      return opened;
    },
    get droppedEvents() {
      return droppedEvents;
    },
  };

  return runtime;
}
