import type {
  AgentHostCommand,
  AgentHostOpenSessionRequest,
  AgentHostSessionSnapshot,
} from "../../shared/agent-host-protocol";
import type {
  ExecutionOwnership,
  SessionRuntime,
  SessionRuntimeBackgroundWork,
  SessionRuntimeCommand,
  SessionRuntimeGates,
  SessionRuntimeListener,
  SessionRuntimeModel,
  SessionRuntimeSendOptions,
  SessionRuntimeSuggestion,
} from "../../shared/session-runtime";
import type { ContextUsage } from "../../shared/session-runtime-state";
import type { SessionEvent } from "../../shared/session-events";
import type { AgentMessage, ToolSelection } from "../../shared/types";
import { isBackgroundSessionSource } from "../../shared/session-source-marker";
import { isSandboxMode, isSandboxPolicy, parseSandboxPolicy, type SandboxPolicy } from "../../shared/sandbox-policy";
import { createLogger } from "../logger";
import { notifyStatus } from "../status-stream/events";
import { forgetWorktreeSignals, signalWorktreeMutations } from "../status-stream/worktree";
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
  let realSessionId = sessionId;
  let sessionFile = request.sessionFile ?? "";
  let running = false;
  let compacting = false;
  let contextUsage: ContextUsage | undefined;
  let toolSelection: ToolSelection = request.toolNames ?? "all";
  let sandboxPolicy: SandboxPolicy =
    request.options?.sandboxPolicy ?? parseSandboxPolicy(request.options?.permissionMode);
  let model: SessionRuntimeModel | null = null;
  let systemPrompt = "";
  let lastAssistant: AgentMessage | null = null;
  let background = isBackgroundSessionSource(request.source ?? "user");
  let executionOwnership: ExecutionOwnership = request.options?.executionOwnership ?? "session";
  let droppedEvents = 0;
  let pendingGates: SessionEvent[] = [];
  const recentSystemPromptBatches: SessionEvent[] = [];

  const forgetGate = (toolCallId: unknown): void => {
    if (typeof toolCallId !== "string") return;
    pendingGates = pendingGates.filter((event) => gateToolCallId(event) !== toolCallId);
  };

  const gates: SessionRuntimeGates = {
    invalidatePermissions() {
      void requestCommand({ kind: "gates", sessionId, action: "invalidate_permissions" }).then(
        (result) => adoptPendingGates(result),
        (error: unknown) => {
          log.warn("denying the pending permissions in the agent host failed", { sessionId, error: String(error) });
        },
      );
    },
  };

  const emitLocal = (event: SessionEvent): void => {
    if (!alive) return;
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {}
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
    pendingGates = [];
    forgetWorktreeSignals(sessionId);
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

  const adoptPendingGates = (value: unknown): void => {
    const gates = (value as { pendingGates?: unknown } | null)?.pendingGates;
    if (Array.isArray(gates)) pendingGates = gates as SessionEvent[];
  };

  const adoptSnapshot = (snapshot: AgentHostSessionSnapshot): void => {
    if (snapshot.realSessionId) realSessionId = snapshot.realSessionId;
    if (snapshot.sessionFile) sessionFile = snapshot.sessionFile;
    toolSelection = snapshot.toolSelection;
    sandboxPolicy = snapshot.sandboxPolicy;
    model = snapshot.model;
    systemPrompt = snapshot.systemPrompt ?? systemPrompt;
    running = snapshot.isRunning;
    compacting = snapshot.isCompacting;
    contextUsage = snapshot.contextUsage;
    background = snapshot.isBackgroundSession;
    executionOwnership = snapshot.executionOwnership ?? "session";
    adoptPendingGates(snapshot);
  };

  const adoptState = (state: Record<string, unknown>): void => {
    if (typeof state.systemPrompt === "string") systemPrompt = state.systemPrompt;
    if (state.model && typeof state.model === "object") model = state.model as SessionRuntimeModel;
    if (state.toolNames === "all" || Array.isArray(state.toolNames)) toolSelection = state.toolNames;
    if (isSandboxPolicy(state.sandboxPolicy)) sandboxPolicy = state.sandboxPolicy;
  };

  const adoptCommandResult = (command: SessionRuntimeCommand, result: unknown): void => {
    switch (command.type) {
      case "get_state":
        if (result && typeof result === "object") adoptState(result as Record<string, unknown>);
        return;
      case "set_model":
        if (result && typeof result === "object") model = result as SessionRuntimeModel;
        return;
      case "set_tools":
        if (command.toolNames === "all") toolSelection = "all";
        else if (Array.isArray(command.toolNames)) toolSelection = [...(command.toolNames as string[])];
        return;
      case "set_sandbox_mode":
        if (isSandboxMode(command.mode)) sandboxPolicy = { ...sandboxPolicy, mode: command.mode };
        return;
    }
  };

  const stop = link.onFrame((frame) => {
    switch (frame.type) {
      case "command":
      case "global_status":
      case "host_status":
        return;
      case "response": {
        const entry = pending.get(frame.id);
        if (!entry) return;
        pending.delete(frame.id);
        if (frame.ok) {
          entry.resolve(frame.result ?? null);
          return;
        }
        if (frame.error?.code === "unknown_session") markGone(`Session runtime is gone: ${sessionId}`);
        entry.reject(new Error(frame.error?.message ?? "agent host command failed"));
        return;
      }
      case "event": {
        if (frame.sessionId !== sessionId) return;
        const wasRunning = running;
        if (frame.state) {
          running = frame.state.isRunning;
          compacting = frame.state.isCompacting;
          contextUsage = frame.state.contextUsage;
          if (frame.state.pendingGates) pendingGates = frame.state.pendingGates;
        }
        if (running !== wasRunning) notifyStatus("session");
        if (frame.event.type === "sandbox_policy_changed") {
          sandboxPolicy = frame.event.policy;
        }
        if (frame.event.type === "message_end") {
          const message = frame.event.message as AgentMessage | undefined;
          if (message && typeof message === "object" && message.role === "assistant") {
            lastAssistant = message;
          }
        }
        if (frame.event.type === "system_prompt_batch") {
          recentSystemPromptBatches.push(frame.event);
          if (recentSystemPromptBatches.length > 100) recentSystemPromptBatches.shift();
        }
        if (!alive) {
          droppedEvents += 1;
          return;
        }
        signalWorktreeMutations(sessionId, request.cwd, frame.event);
        emitLocal(frame.event);
        return;
      }
      default: {
        const exhaustive: never = frame;
        return exhaustive;
      }
    }
  });

  const stopClose = link.onClose(() => {
    markGone("agent host link closed");
  });

  const opened = (async (): Promise<AgentHostSessionSnapshot> => {
    const snapshot = (await requestCommand({ kind: "open_session", request })) as AgentHostSessionSnapshot;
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
    gates,
    get realSessionId() {
      return realSessionId;
    },
    get sessionFile() {
      return sessionFile;
    },
    get toolSelection() {
      return toolSelection;
    },
    get sandboxPolicy() {
      return sandboxPolicy;
    },
    get isBackgroundSession() {
      return background;
    },
    get executionOwnership() {
      return executionOwnership;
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
      void requestCommand({ kind: "send", sessionId, command: { type: "append_session_info", name } }).catch(
        (error: unknown) => {
          log.warn("append session info forwarded to the agent host failed", { sessionId, error: String(error) });
        },
      );
    },
    appendCustomEntry(customType: string, data?: unknown) {
      void requestCommand({
        kind: "send",
        sessionId,
        command: { type: "append_custom_entry", customType, data },
      }).catch((error: unknown) => {
        log.warn("append custom entry forwarded to the agent host failed", { sessionId, error: String(error) });
      });
    },
    async rename(name: string) {
      await opened;
      const result = await requestCommand({ kind: "action", sessionId, action: "rename_session", name });
      if (!(result as { synced?: boolean } | null)?.synced) {
        throw new Error(`The agent host does not hold session ${sessionId} to rename`);
      }
    },
    async backgroundWork() {
      await opened;
      return (await requestCommand({ kind: "work_status", sessionId })) as SessionRuntimeBackgroundWork;
    },

    setToolSelection(selection: unknown) {
      if (selection === "all") toolSelection = "all";
      else if (Array.isArray(selection) && selection.every((name) => typeof name === "string")) {
        toolSelection = [...(selection as string[])];
      }
    },
    emitSuggestion(publication: SessionRuntimeSuggestion) {
      emitLocal({ type: "suggested_prompt", ...publication });
    },
    emitTreeUpdate() {
      void requestCommand({ kind: "send", sessionId, command: { type: "emit_tree_update" } }).catch(
        (error: unknown) => {
          log.warn("asking the agent host for a tree update failed", { sessionId, error: String(error) });
        },
      );
    },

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
      return pendingGates.map((event) => ({ ...event }));
    },
    snapshotLiveSystemPromptBatches() {
      return [...recentSystemPromptBatches];
    },

    async send(command: Record<string, unknown>, options?: SessionRuntimeSendOptions) {
      await opened;
      const result = await requestCommand({ kind: "send", sessionId, command, ...(options ? { options } : {}) });
      adoptCommandResult(command as SessionRuntimeCommand, result);
      if (command.type === "permission_decision") {
        forgetGate(command.toolCallId);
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

function gateToolCallId(event: SessionEvent): string | null {
  if (event.type === "permission_request" || event.type === "ask_user_questions_request") {
    return event.toolCallId;
  }
  return null;
}
