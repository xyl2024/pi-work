import type { ContextUsage } from "./session-runtime-state";
import type { SessionEvent } from "./session-events";
import type {
  ExecutionOwnership,
  SessionRuntimeCommand,
  SessionRuntimeSendOptions,
} from "./session-runtime";
import type { SubagentTaskOrigin, SubagentTaskStatus, ToolSelection } from "./types";

import type { LegacyPermissionMode, SandboxPolicy } from "./sandbox-policy";
import type { LlmAuditSource } from "./llm-audit-types";
import type { BackgroundJobView } from "./background-jobs";

import { BACKGROUND_COMMAND_STATUSES } from "./wait-command-tool-types";

export const AGENT_HOST_PROTOCOL_VERSION = 1;

export const AGENT_HOST_FRAME_TYPES = ["command", "response", "event", "host_status", "global_status"] as const;

export type AgentHostFrameType = (typeof AGENT_HOST_FRAME_TYPES)[number];

export const AGENT_HOST_HOST_STATUSES = ["ready", "busy", "idle", "shutdown"] as const;

export type AgentHostHostStatus = (typeof AGENT_HOST_HOST_STATUSES)[number];

export const AGENT_HOST_GLOBAL_SIGNALS = ["token_audit", "background_jobs"] as const;

export type AgentHostGlobalSignal = (typeof AGENT_HOST_GLOBAL_SIGNALS)[number];

export const AGENT_HOST_SESSION_SOURCES = [
  "user",
  "scheduled",
  "subagent",
  "h5",
  "dreaming",
  "channel",
] as const;

export type AgentHostSessionSource = (typeof AGENT_HOST_SESSION_SOURCES)[number];

export const AGENT_HOST_ERROR_CODES = [
  "unsupported_command",
  "not_implemented",
  "unknown_session",
  "bad_request",
  "internal",
] as const;

export type AgentHostErrorCode = (typeof AGENT_HOST_ERROR_CODES)[number];

export interface AgentHostSessionOptions {
  model?: { provider: string; modelId: string };
  thinkingLevel?: string;
  allowedToolNames?: string[];
  systemPromptPrefix?: string;
  systemPromptOverride?: string;
  stripDefaultSystemPromptSections?: boolean;
  persistToolSelection?: boolean;
  parentSessionId?: string;
  permissionMode?: LegacyPermissionMode | SandboxPolicy;
  sandboxPolicy?: SandboxPolicy;
  assistant?: boolean;
  executionOwnership?: ExecutionOwnership;
  channelId?: string;
}

export interface AgentHostOpenSessionRequest {
  sessionId: string;
  sessionFile: string | null;
  cwd: string;
  toolNames?: ToolSelection;
  source?: AgentHostSessionSource;
  options?: AgentHostSessionOptions;
}

export interface AgentHostSessionSnapshot {
  sessionId: string;
  realSessionId: string;
  sessionFile: string;
  toolSelection: ToolSelection;
  sandboxPolicy: SandboxPolicy;
  isBackgroundSession: boolean;
  executionOwnership: ExecutionOwnership;
  model: { id: string; provider: string } | null;
  source: LlmAuditSource;
  isAlive: boolean;
  isRunning: boolean;
  isCompacting: boolean;
  systemPrompt: string;
  contextUsage?: ContextUsage;
  pendingGates: SessionEvent[];
}

export const AGENT_HOST_GATE_ACTIONS = ["invalidate_permissions"] as const;

export type AgentHostGateAction = (typeof AGENT_HOST_GATE_ACTIONS)[number];

export const AGENT_HOST_HOST_SIDE_ACTIONS = ["rename_session", "subagent_manual_input"] as const;

export const AGENT_HOST_MOTHER_SIDE_ACTIONS = ["send_wechat_message"] as const;

export const AGENT_HOST_ACTIONS = [
  ...AGENT_HOST_HOST_SIDE_ACTIONS,
  ...AGENT_HOST_MOTHER_SIDE_ACTIONS,
] as const;

export type AgentHostAction = (typeof AGENT_HOST_ACTIONS)[number];

export type AgentHostActionCommand =
  | { kind: "action"; sessionId: string; action: "rename_session"; name: string }
  | {
      kind: "action";
      sessionId: string;
      action: "subagent_manual_input";
      message: string;
      requestId?: string | null;
      hasImages?: boolean;
    }
  | {
      kind: "action";
      sessionId: string;
      action: "send_wechat_message";
      channelId: string;
      recipientId: string;
      text: string;
    };

export interface AgentHostRenameResult {
  synced: boolean;
}

export type AgentHostSubagentManualInputResult =
  | {
      ok: true;
      taskId: string;
      childSessionId: string | null;
      status: SubagentTaskStatus;
      subagentName: string;
      description: string;
      origin: SubagentTaskOrigin;
      parentSessionId: string;
      deduped: boolean;
    }
  | { ok: false; code: string; message: string };

export interface AgentHostWechatSendResult {
  text: string;
  details: {
    capability: string;
    channelId: string;
    recipientId: string;
    textLength: number;
    sent: boolean;
    error?: string;
    errorMessage?: string;
  };
}

export const AGENT_HOST_QUERY_ACTIONS = [
  "background_jobs",
  "subagent_tasks",
  "stop_all_subagent_tasks",
  "session_context_usage",
] as const;

export type AgentHostQueryAction = (typeof AGENT_HOST_QUERY_ACTIONS)[number];

export const BACKGROUND_JOB_STATUSES = BACKGROUND_COMMAND_STATUSES;

export interface AgentHostToolCatalogEntry {
  name: string;
  description: string;
  parameters?: unknown;
  active: boolean;
  exposure?: string;
}

export type AgentHostBackgroundJobDetail = BackgroundJobView;

export interface AgentHostSubagentTaskLive {
  taskId: string;
  status: SubagentTaskStatus | null;
}

export interface AgentHostSubagentTasksDetail {
  isStopping: boolean;
  tasks: AgentHostSubagentTaskLive[];
}

export interface AgentHostStopAllSubagentsDetail {
  stopped: number;
  stopping: boolean;
}

export type AgentHostSessionContextUsageDetail = ContextUsage | null;

export type AgentHostCommand =
  | { kind: "open_session"; request: AgentHostOpenSessionRequest }
  | {
      kind: "send";
      sessionId: string;
      command: SessionRuntimeCommand;
      options?: SessionRuntimeSendOptions;
    }
  | { kind: "gates"; sessionId: string; action: AgentHostGateAction }
  | { kind: "close_session"; sessionId: string }
  | { kind: "subscribe"; sessionId: string }
  | { kind: "unsubscribe"; sessionId: string }
  | { kind: "work_status"; sessionId: string }
  | AgentHostActionCommand
  | { kind: "query"; sessionId: string; action: AgentHostQueryAction }
  | { kind: "tool_catalog"; cwd: string; source: AgentHostSessionSource }
  | { kind: "ping" };

export type AgentHostCommandKind = AgentHostCommand["kind"];

export const AGENT_HOST_COMMAND_KINDS = [
  "open_session",
  "send",
  "gates",
  "close_session",
  "subscribe",
  "unsubscribe",
  "work_status",
  "action",
  "query",
  "tool_catalog",
  "ping",
] as const;

export const AGENT_HOST_READ_ONLY_SEND_COMMANDS = [
  "get_state",
  "get_tools",
  "get_context_composition",
] as const;

export const AGENT_HOST_TURN_SEND_COMMANDS = [
  "prompt",
  "abort",
  "steer",
  "follow_up",
  "ask_user_questions_answer",
] as const;

export const AGENT_HOST_SESSION_ENTRY_SEND_COMMANDS = [
  "append_session_info",
  "append_custom_entry",
] as const;

export const AGENT_HOST_GATE_SEND_COMMANDS = ["permission_decision"] as const;

export const AGENT_HOST_SESSION_CONTROL_SEND_COMMANDS = [
  "compact",
  "navigate_tree",
  "set_model",
  "set_thinking_level",
  "set_tools",
  "set_sandbox_mode",
  "set_auto_retry",
] as const;

export const AGENT_HOST_LOCAL_SEND_COMMANDS = ["emit_tree_update"] as const;

export interface AgentHostCommandFrame {
  type: "command";
  id: string;
  command: AgentHostCommand;
}

export interface AgentHostResponseFrame {
  type: "response";
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: AgentHostErrorCode; message: string };
}

export interface AgentHostEventFrame {
  type: "event";
  sessionId: string;
  event: SessionEvent;
  state?: AgentHostEventState;
}

export interface AgentHostEventState {
  isRunning: boolean;
  isCompacting: boolean;
  contextUsage?: ContextUsage;
  pendingGates?: SessionEvent[];
}

export interface AgentHostHostStatusFrame {
  type: "host_status";
  status: AgentHostHostStatus;
  at: number;
}

export interface AgentHostBackgroundJobsSnapshot {
  sessionId: string;
  cwd: string;
  jobs: BackgroundJobView[];
}

export type AgentHostGlobalStatusFrame =
  | { type: "global_status"; signal: "token_audit"; at: number }
  | {
      type: "global_status";
      signal: "background_jobs";
      at: number;
      backgroundJobs: AgentHostBackgroundJobsSnapshot;
    };

export type AgentHostFrame =
  | AgentHostCommandFrame
  | AgentHostResponseFrame
  | AgentHostEventFrame
  | AgentHostHostStatusFrame
  | AgentHostGlobalStatusFrame;

export type AgentHostDecodeFailure =
  | "not_json"
  | "unknown_type"
  | "missing_id"
  | "malformed";

export type AgentHostDecodeResult =
  | { ok: true; frame: AgentHostFrame }
  | { ok: false; reason: AgentHostDecodeFailure; detail: string };

export function encodeAgentHostFrame(frame: AgentHostFrame): string {
  return JSON.stringify(frame);
}

const FRAME_TYPE_SET: ReadonlySet<string> = new Set(AGENT_HOST_FRAME_TYPES);
const STATUS_SET: ReadonlySet<string> = new Set(AGENT_HOST_HOST_STATUSES);
const GLOBAL_SIGNAL_SET: ReadonlySet<string> = new Set(AGENT_HOST_GLOBAL_SIGNALS);
const COMMAND_KIND_SET: ReadonlySet<string> = new Set(AGENT_HOST_COMMAND_KINDS);
const GATE_ACTION_SET: ReadonlySet<string> = new Set(AGENT_HOST_GATE_ACTIONS);
const ACTION_SET: ReadonlySet<string> = new Set(AGENT_HOST_ACTIONS);
const QUERY_ACTION_SET: ReadonlySet<string> = new Set(AGENT_HOST_QUERY_ACTIONS);
const ERROR_CODE_SET: ReadonlySet<string> = new Set(AGENT_HOST_ERROR_CODES);
const BACKGROUND_JOB_STATUS_SET: ReadonlySet<string> = new Set(BACKGROUND_JOB_STATUSES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function decodeCommand(value: unknown): AgentHostCommand | null {
  if (!isRecord(value)) return null;
  const kind = value.kind;
  if (typeof kind !== "string" || !COMMAND_KIND_SET.has(kind)) return null;
  if (kind === "open_session") {
    const request = value.request;
    if (!isRecord(request)) return null;
    if (!nonEmptyString(request.sessionId)) return null;
    if (typeof request.cwd !== "string") return null;
    const sessionFile = request.sessionFile;
    if (sessionFile !== null && typeof sessionFile !== "string") return null;
    return value as unknown as AgentHostCommand;
  }
  if (kind === "send") {
    if (!nonEmptyString(value.sessionId)) return null;
    if (!isRecord(value.command)) return null;
    return value as unknown as AgentHostCommand;
  }
  if (kind === "ping") return value as unknown as AgentHostCommand;
  if (kind === "gates") {
    if (!nonEmptyString(value.sessionId)) return null;
    if (typeof value.action !== "string" || !GATE_ACTION_SET.has(value.action)) return null;
    return value as unknown as AgentHostCommand;
  }
  if (kind === "action") {
    if (!nonEmptyString(value.sessionId)) return null;
    if (typeof value.action !== "string" || !ACTION_SET.has(value.action)) return null;
    return value as unknown as AgentHostCommand;
  }
  if (kind === "query") {
    if (!nonEmptyString(value.sessionId)) return null;
    if (typeof value.action !== "string" || !QUERY_ACTION_SET.has(value.action)) return null;
    return value as unknown as AgentHostCommand;
  }
  if (kind === "tool_catalog") {
    if (!nonEmptyString(value.cwd)) return null;
    if (typeof value.source !== "string") return null;
    return value as unknown as AgentHostCommand;
  }
  if (!nonEmptyString(value.sessionId)) return null;
  return value as unknown as AgentHostCommand;
}

export function decodeAgentHostFrame(raw: string): AgentHostDecodeResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "not_json", detail: previewOf(raw) };
  }
  if (!isRecord(parsed)) {
    return { ok: false, reason: "malformed", detail: "frame is not an object" };
  }
  const type = parsed.type;
  if (typeof type !== "string" || !FRAME_TYPE_SET.has(type)) {
    return { ok: false, reason: "unknown_type", detail: previewOf(type) };
  }
  if (type === "host_status") {
    if (typeof parsed.status !== "string" || !STATUS_SET.has(parsed.status)) {
      return { ok: false, reason: "malformed", detail: previewOf(parsed.status) };
    }
    const at = typeof parsed.at === "number" && Number.isFinite(parsed.at) ? parsed.at : 0;
    return { ok: true, frame: { type: "host_status", status: parsed.status as AgentHostHostStatus, at } };
  }
  if (type === "global_status") {
    if (typeof parsed.signal !== "string" || !GLOBAL_SIGNAL_SET.has(parsed.signal)) {
      return { ok: false, reason: "malformed", detail: previewOf(parsed.signal) };
    }
    const at = typeof parsed.at === "number" && Number.isFinite(parsed.at) ? parsed.at : 0;
    const signal = parsed.signal as AgentHostGlobalSignal;
    switch (signal) {
      case "token_audit":
        return { ok: true, frame: { type: "global_status", signal, at } };
      case "background_jobs": {
        const backgroundJobs = decodeBackgroundJobsSnapshot(parsed.backgroundJobs);
        if (!backgroundJobs) {
          return { ok: false, reason: "malformed", detail: "background_jobs without a job snapshot" };
        }
        return { ok: true, frame: { type: "global_status", signal, at, backgroundJobs } };
      }
    }
  }
  if (type === "event") {
    if (!nonEmptyString(parsed.sessionId)) {
      return { ok: false, reason: "missing_id", detail: "event without sessionId" };
    }
    if (!isRecord(parsed.event) || !nonEmptyString(parsed.event.type)) {
      return { ok: false, reason: "malformed", detail: "event without type" };
    }
    const state = isRecord(parsed.state) ? decodeEventState(parsed.state) : undefined;
    return {
      ok: true,
      frame: {
        type: "event",
        sessionId: parsed.sessionId,
        event: parsed.event as SessionEvent,
        ...(state ? { state } : {}),
      },
    };
  }
  if (!nonEmptyString(parsed.id)) {
    return { ok: false, reason: "missing_id", detail: previewOf(type) };
  }
  if (type === "command") {
    const command = decodeCommand(parsed.command);
    if (!command) {
      return { ok: false, reason: "malformed", detail: "command payload rejected" };
    }
    return { ok: true, frame: { type: "command", id: parsed.id, command } };
  }
  if (typeof parsed.ok !== "boolean") {
    return { ok: false, reason: "malformed", detail: "response without ok flag" };
  }
  if (parsed.ok) {
    return { ok: true, frame: { type: "response", id: parsed.id, ok: true, result: parsed.result } };
  }
  const error = parsed.error;
  const code = isRecord(error) && typeof error.code === "string" && ERROR_CODE_SET.has(error.code)
    ? (error.code as AgentHostErrorCode)
    : "internal";
  const message = isRecord(error) && typeof error.message === "string"
    ? error.message
    : "host reported a failure";
  return { ok: true, frame: { type: "response", id: parsed.id, ok: false, error: { code, message } } };
}

function decodeBackgroundJobView(value: unknown): BackgroundJobView | null {
  if (!isRecord(value)) return null;
  if (!nonEmptyString(value.jobId) || typeof value.command !== "string") return null;
  if (typeof value.cwd !== "string" || typeof value.status !== "string") return null;
  if (!BACKGROUND_JOB_STATUS_SET.has(value.status)) return null;
  if (typeof value.startedAt !== "number" || typeof value.output !== "string") return null;
  if (typeof value.outputTruncated !== "boolean") return null;
  return {
    jobId: value.jobId,
    command: value.command,
    cwd: value.cwd,
    status: value.status as BackgroundJobView["status"],
    exitCode: typeof value.exitCode === "number" ? value.exitCode : null,
    startedAt: value.startedAt,
    endedAt: typeof value.endedAt === "number" ? value.endedAt : null,
    output: value.output,
    outputTruncated: value.outputTruncated,
  };
}

function decodeBackgroundJobsSnapshot(value: unknown): AgentHostBackgroundJobsSnapshot | null {
  if (!isRecord(value)) return null;
  if (!nonEmptyString(value.sessionId) || !nonEmptyString(value.cwd)) return null;
  if (!Array.isArray(value.jobs)) return null;
  const jobs: BackgroundJobView[] = [];
  for (const raw of value.jobs) {
    const job = decodeBackgroundJobView(raw);
    if (!job) return null;
    jobs.push(job);
  }
  return { sessionId: value.sessionId, cwd: value.cwd, jobs };
}

function decodeEventState(state: Record<string, unknown>): AgentHostEventState {
  const usage = state.contextUsage;
  const gates = state.pendingGates;
  return {
    isRunning: state.isRunning === true,
    isCompacting: state.isCompacting === true,
    ...(isRecord(usage) ? { contextUsage: usage as unknown as ContextUsage } : {}),
    ...(Array.isArray(gates) ? { pendingGates: gates as SessionEvent[] } : {}),
  };
}

function previewOf(value: unknown): string {
  const text = typeof value === "string" ? value : String(value);
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

export interface AgentHostFrameSplitter {
  push(chunk: string): void;
  flush(): void;
}

export function createAgentHostFrameSplitter(onFrame: (raw: string) => void): AgentHostFrameSplitter {
  let buffer = "";
  const emit = (line: string): void => {
    const raw = line.endsWith("\r") ? line.slice(0, -1) : line;
    if (raw.length === 0) return;
    onFrame(raw);
  };
  return {
    push(chunk: string): void {
      buffer += chunk;
      let index = buffer.indexOf("\n");
      while (index !== -1) {
        emit(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf("\n");
      }
    },
    flush(): void {
      if (buffer.length === 0) return;
      const rest = buffer;
      buffer = "";
      emit(rest);
    },
  };
}
