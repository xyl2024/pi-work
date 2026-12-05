import {
  AGENT_HOST_GATE_SEND_COMMANDS,
  AGENT_HOST_LOCAL_SEND_COMMANDS,
  AGENT_HOST_PROTOCOL_VERSION,
  AGENT_HOST_READ_ONLY_SEND_COMMANDS,
  AGENT_HOST_SESSION_CONTROL_SEND_COMMANDS,
  AGENT_HOST_SESSION_ENTRY_SEND_COMMANDS,
  AGENT_HOST_TURN_SEND_COMMANDS,
  type AgentHostCommand,
  type AgentHostCommandFrame,
  type AgentHostErrorCode,
  type AgentHostEventState,
  type AgentHostGateAction,
  type AgentHostHostStatus,
  type AgentHostOpenSessionRequest,
  type AgentHostSessionSnapshot,
} from "../../shared/agent-host-protocol";
import type {
  SessionRuntime,
  SessionRuntimeBackgroundWork,
  SessionRuntimeCommand,
} from "../../shared/session-runtime";
import { isSessionPermissionMode } from "../../shared/permission-mode";
import { createLogger } from "../logger";
import { countSessionBackgroundWork } from "../session-background-work";
import { runAgentHostAction, type AgentHostManualInput } from "./host-actions";
import type { SubagentManualTaskResult } from "../subagent-manual-input";
import type { AgentHostLink } from "./link";

const log = createLogger("agent-host");

export const DEFAULT_AGENT_HOST_IDLE_EXIT_MS = 5 * 60 * 1000;

export function resolveAgentHostIdleExitMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.PI_WORK_AGENT_IDLE_EXIT_MS?.trim();
  if (!raw) return DEFAULT_AGENT_HOST_IDLE_EXIT_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_AGENT_HOST_IDLE_EXIT_MS;
}

const SUPPORTED_SEND_COMMANDS: ReadonlySet<string> = new Set([
  ...AGENT_HOST_READ_ONLY_SEND_COMMANDS,
  ...AGENT_HOST_SESSION_ENTRY_SEND_COMMANDS,
  ...AGENT_HOST_TURN_SEND_COMMANDS,
  ...AGENT_HOST_GATE_SEND_COMMANDS,
  ...AGENT_HOST_SESSION_CONTROL_SEND_COMMANDS,
  ...AGENT_HOST_LOCAL_SEND_COMMANDS,
]);

const LOCAL_SEND_COMMANDS: ReadonlySet<string> = new Set(AGENT_HOST_LOCAL_SEND_COMMANDS);

export type AgentHostStopReason = "idle" | "shutdown";

export interface AgentHostTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface AgentHostOptions {
  link: AgentHostLink;
  openSession(request: AgentHostOpenSessionRequest): Promise<SessionRuntime>;
  idleExitMs: number;
  onStop(reason: AgentHostStopReason): void;
  countWork?: (sessionId: string) => SessionRuntimeBackgroundWork;
  submitManualInput?: (input: AgentHostManualInput) => SubagentManualTaskResult;
  now?: () => number;
  timers?: AgentHostTimers;
}

export interface AgentHost {
  handleCommand(frame: AgentHostCommandFrame): void;
  stop(reason: AgentHostStopReason): void;
  readonly sessionIds: string[];
  readonly pendingGateCount: number;
}

interface HostSession {
  runtime: SessionRuntime;
  unsubscribe: () => void;
  subscribed: boolean;
  stopListening: () => void;
}

const systemTimers: AgentHostTimers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function snapshotOf(runtime: SessionRuntime): AgentHostSessionSnapshot {
  return {
    sessionId: runtime.sessionId,
    sessionFile: runtime.sessionFile,
    toolSelection: runtime.toolSelection,
    permissionMode: runtime.permissionMode,
    isBackgroundSession: runtime.isBackgroundSession,
    model: runtime.model,
    source: runtime.source,
    isAlive: runtime.isAlive(),
    isRunning: runtime.isRunning(),
    isCompacting: runtime.isCompacting(),
    systemPrompt: runtime.effectiveSystemPrompt(),
    pendingGates: runtime.snapshotPendingGates(),
    ...(runtime.getContextUsage() ? { contextUsage: runtime.getContextUsage() } : {}),
  };
}

function eventStateOf(runtime: SessionRuntime): AgentHostEventState {
  const usage = runtime.getContextUsage();
  return {
    isRunning: runtime.isRunning(),
    isCompacting: runtime.isCompacting(),
    pendingGates: runtime.snapshotPendingGates(),
    ...(usage ? { contextUsage: usage } : {}),
  };
}

function applyGateAction(runtime: SessionRuntime, action: AgentHostGateAction): void {
  if (action === "clear_session_memo") runtime.gates.clearSessionMemo();
  else runtime.gates.invalidatePermissions();
}

function applyLocalCommand(runtime: SessionRuntime, command: SessionRuntimeCommand): void {
  if (command.type === "emit_tree_update") runtime.emitTreeUpdate();
  else if (command.type === "apply_transient_permission_mode") {
    if (!isSessionPermissionMode(command.mode)) {
      throw new Error(`Unknown permission mode: ${String(command.mode)}`);
    }
    runtime.applyTransientPermissionMode(command.mode);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createAgentHost(options: AgentHostOptions): AgentHost {
  const { link } = options;
  const now = options.now ?? (() => Date.now());
  const timers = options.timers ?? systemTimers;
  const countWork = options.countWork ?? countSessionBackgroundWork;
  const sessions = new Map<string, HostSession>();
  let idleHandle: unknown = null;
  let stopped = false;

  const status = (value: AgentHostHostStatus): void => {
    link.send({ type: "host_status", status: value, at: now() });
  };

  const respondOk = (id: string, result: unknown): void => {
    link.send({ type: "response", id, ok: true, result });
  };

  const respondError = (id: string, code: AgentHostErrorCode, message: string): void => {
    log.warn("agent host command failed", { id, code, message });
    link.send({ type: "response", id, ok: false, error: { code, message } });
  };

  const cancelIdleExit = (): void => {
    if (idleHandle === null) return;
    timers.clear(idleHandle);
    idleHandle = null;
  };

  const scheduleIdleExit = (): void => {
    if (stopped || idleHandle !== null || sessions.size > 0) return;
    status("idle");
    idleHandle = timers.set(() => {
      idleHandle = null;
      if (stopped || sessions.size > 0) return;
      log.info("agent host exiting after an idle stretch", { idleExitMs: options.idleExitMs });
      stop("idle");
    }, options.idleExitMs);
  };

  const stop = (reason: AgentHostStopReason): void => {
    if (stopped) return;
    stopped = true;
    cancelIdleExit();
    for (const sessionId of [...sessions.keys()]) {
      closeSession(sessionId);
    }
    status("shutdown");
    options.onStop(reason);
  };

  const closeSession = (sessionId: string): void => {
    const entry = sessions.get(sessionId);
    if (!entry) return;
    sessions.delete(sessionId);
    entry.unsubscribe();
    entry.stopListening();
    try {
      entry.runtime.destroy();
    } catch (error) {
      log.warn("agent host session destroy failed", { sessionId, error: messageOf(error) });
    }
  };

  const openSession = async (frame: AgentHostCommandFrame, request: AgentHostOpenSessionRequest): Promise<void> => {
    const existing = sessions.get(request.sessionId);
    if (existing?.runtime.isAlive()) {
      respondOk(frame.id, snapshotOf(existing.runtime));
      return;
    }
    cancelIdleExit();
    const runtime = await options.openSession(request);
    const sessionId = request.sessionId;
    const entry: HostSession = {
      runtime,
      subscribed: false,
      unsubscribe: () => {},
      stopListening: () => {},
    };
    entry.unsubscribe = runtime.onEvent((event) => {
      if (stopped || !entry.subscribed) return;
      link.send({ type: "event", sessionId, event, state: eventStateOf(runtime) });
    });
    entry.stopListening = runtime.onDestroy(() => {
      if (sessions.get(sessionId) === entry) {
        sessions.delete(sessionId);
        scheduleIdleExit();
      }
    });
    sessions.set(sessionId, entry);
    status("busy");
    respondOk(frame.id, snapshotOf(runtime));
  };

  const dispatch = async (frame: AgentHostCommandFrame, command: AgentHostCommand): Promise<void> => {
    switch (command.kind) {
      case "ping":
        respondOk(frame.id, {
          version: AGENT_HOST_PROTOCOL_VERSION,
          now: now(),
          sessionIds: [...sessions.keys()],
        });
        return;
      case "open_session":
        await openSession(frame, command.request);
        return;
      case "close_session": {
        closeSession(command.sessionId);
        scheduleIdleExit();
        respondOk(frame.id, { closed: true });
        return;
      }
      case "subscribe": {
        const entry = sessions.get(command.sessionId);
        if (!entry) {
          respondError(frame.id, "unknown_session", `No such session: ${command.sessionId}`);
          return;
        }
        entry.subscribed = true;
        respondOk(frame.id, { subscribed: true });
        return;
      }
      case "unsubscribe": {
        const entry = sessions.get(command.sessionId);
        if (!entry) {
          respondError(frame.id, "unknown_session", `No such session: ${command.sessionId}`);
          return;
        }
        entry.subscribed = false;
        respondOk(frame.id, { subscribed: false });
        return;
      }
      case "work_status": {
        respondOk(frame.id, countWork(command.sessionId));
        return;
      }
      case "send":
        await dispatchSend(frame, command);
        return;
      case "gates": {
        const entry = sessions.get(command.sessionId);
        if (!entry) {
          respondError(frame.id, "unknown_session", `No such session: ${command.sessionId}`);
          return;
        }
        applyGateAction(entry.runtime, command.action);
        respondOk(frame.id, { pendingGates: entry.runtime.snapshotPendingGates() });
        return;
      }
      case "action": {
        const result = await runAgentHostAction(command, {
          runtime: (sessionId) => sessions.get(sessionId)?.runtime,
          ...(options.submitManualInput ? { submitManualInput: options.submitManualInput } : {}),
        });
        respondOk(frame.id, result);
        return;
      }
      default:
        respondError(frame.id, "unsupported_command", "Unsupported command");
    }
  };

  const dispatchSend = async (
    frame: AgentHostCommandFrame,
    command: Extract<AgentHostCommand, { kind: "send" }>,
  ): Promise<void> => {
    const entry = sessions.get(command.sessionId);
    if (!entry || !entry.runtime.isAlive()) {
      respondError(frame.id, "unknown_session", `No such session: ${command.sessionId}`);
      return;
    }
    const type = command.command.type;
    if (typeof type !== "string") {
      respondError(frame.id, "bad_request", "Command without a type");
      return;
    }
    if (!SUPPORTED_SEND_COMMANDS.has(type)) {
      respondError(frame.id, "unsupported_command", `Unsupported command: ${type}`);
      return;
    }
    if (LOCAL_SEND_COMMANDS.has(type)) {
      try {
        applyLocalCommand(entry.runtime, command.command);
        respondOk(frame.id, null);
      } catch (error) {
        respondError(frame.id, "internal", messageOf(error));
      }
      return;
    }
    try {
      const result = await entry.runtime.send(command.command, command.options);
      respondOk(frame.id, result ?? null);
    } catch (error) {
      respondError(frame.id, "internal", messageOf(error));
    }
  };

  scheduleIdleExit();

  return {
    handleCommand(frame) {
      if (stopped) {
        respondError(frame.id, "internal", "The agent host is shutting down");
        return;
      }
      void dispatch(frame, frame.command).catch((error: unknown) => {
        respondError(frame.id, "internal", messageOf(error));
      });
    },
    stop,
    get sessionIds() {
      return [...sessions.keys()];
    },
    get pendingGateCount() {
      let count = 0;
      for (const entry of sessions.values()) count += entry.runtime.snapshotPendingGates().length;
      return count;
    },
  };
}
