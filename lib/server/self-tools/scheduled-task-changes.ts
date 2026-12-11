import type { ChangeKind, SchedulerCapability } from "@/lib/server/scheduler/capability";
import { SchedulerCapabilityError } from "@/lib/server/scheduler/errors";
import { CHANGE_KINDS } from "@/lib/server/scheduler/changes";
import type { ScheduledTask } from "@/lib/server/scheduler/store";
import {
  DEFAULT_SANDBOX_POLICY,
  isApprovalPolicy,
  isSandboxMode,
  type SandboxPolicy,
} from "@/lib/shared/sandbox-policy";

export interface PiWorkCallTurn {
  sessionId: string;
}

type ClearableField = "model" | "thinkingLevel" | "toolNames" | "maxLifetimeMs" | "notification";

const CLEARABLE_FIELDS: readonly ClearableField[] = [
  "model",
  "thinkingLevel",
  "toolNames",
  "maxLifetimeMs",
  "notification",
];

const CLEARED_KEYS: Record<ClearableField, readonly string[]> = {
  model: ["provider", "modelId"],
  thinkingLevel: ["thinkingLevel"],
  toolNames: ["toolNames"],
  maxLifetimeMs: ["maxLifetimeMs"],
  notification: ["notification"],
};

export interface ScheduledTaskChangeParams {
  kind: ChangeKind;
  taskId?: string;
  name?: string;
  cron?: string;
  cwd?: string;
  prompt?: string;
  provider?: string;
  modelId?: string;
  thinkingLevel?: string;
  toolNames?: string[];
  sandboxMode?: string;
  approval?: string;
  maxLifetimeMs?: number;
  timezone?: string;
  enabled?: boolean;
  notification?: SchedulerNotificationParams;
  clearFields?: ClearableField[];
}

export interface SchedulerNotificationParams {
  onSuccess?: boolean;
  onError?: boolean;
  onTimeout?: boolean;
  channels: { type: string; recipientId: string; channelId?: string }[];
}

export interface ChangeScheduledTaskDetails {
  capability: "change_scheduled_task";
  kind: ChangeKind | null;
  taskId: string | null;
  task: ScheduledTask | null;
  runId: string | null;
  source: string | null;
  summary: string | null;
  nextRunAt: number | null;
  nextRunText: string | null;
  error?: string;
}

function schedulerErrorText(error: unknown): string {
  const code = (error as { code?: string }).code;
  const message = error instanceof Error ? error.message : String(error);
  return code ? `Error [${code}]: ${message}` : `Error: ${message}`;
}

function capabilityErrorCode(error: unknown): string | null {
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

function asSandboxPolicy(params: ScheduledTaskChangeParams): SandboxPolicy | undefined {
  if (params.sandboxMode === undefined && params.approval === undefined) return undefined;
  const policy = {
    mode: isSandboxMode(params.sandboxMode) ? params.sandboxMode : DEFAULT_SANDBOX_POLICY.mode,
    approval: isApprovalPolicy(params.approval) ? params.approval : DEFAULT_SANDBOX_POLICY.approval,
  };
  return policy;
}

function createPayload(params: ScheduledTaskChangeParams) {
  return {
    name: params.name ?? "",
    cron: params.cron ?? "",
    cwd: params.cwd ?? "",
    prompt: params.prompt ?? "",
    enabled: params.enabled,
    provider: params.provider ?? null,
    modelId: params.modelId ?? null,
    thinkingLevel: params.thinkingLevel ?? null,
    toolNames: params.toolNames ?? null,
    sandboxPolicy: asSandboxPolicy(params),
    maxLifetimeMs: params.maxLifetimeMs ?? null,
    timezone: params.timezone,
    notification: params.notification,
  };
}

function updatePayload(params: ScheduledTaskChangeParams) {
  const patch: Record<string, unknown> = { id: params.taskId ?? "" };
  if (params.name !== undefined) patch.name = params.name;
  if (params.cron !== undefined) patch.cron = params.cron;
  if (params.cwd !== undefined) patch.cwd = params.cwd;
  if (params.prompt !== undefined) patch.prompt = params.prompt;
  if (params.enabled !== undefined) patch.enabled = params.enabled;
  if (params.provider !== undefined) patch.provider = params.provider;
  if (params.modelId !== undefined) patch.modelId = params.modelId;
  if (params.thinkingLevel !== undefined) patch.thinkingLevel = params.thinkingLevel;
  if (params.toolNames !== undefined) patch.toolNames = params.toolNames;
  if (params.sandboxMode !== undefined || params.approval !== undefined) patch.sandboxPolicy = asSandboxPolicy(params);
  if (params.maxLifetimeMs !== undefined) patch.maxLifetimeMs = params.maxLifetimeMs;
  if (params.timezone !== undefined) patch.timezone = params.timezone;
  if (params.notification !== undefined) patch.notification = params.notification;
  for (const field of params.clearFields ?? []) {
    for (const key of CLEARED_KEYS[field]) patch[key] = null;
  }
  return patch;
}

export function changePayloadOf(params: ScheduledTaskChangeParams): unknown {
  switch (params.kind) {
    case "create":
      return createPayload(params);
    case "update":
      return updatePayload(params);
    case "delete":
    case "run_now":
      return { id: params.taskId ?? "" };
    case "set_enabled":
      return { id: params.taskId ?? "", enabled: params.enabled };
  }
}

function assertChangeParams(params: ScheduledTaskChangeParams): void {
  if (!CHANGE_KINDS.includes(params.kind)) {
    throw new SchedulerCapabilityError(
      "validation",
      "kind is required: create, update, delete, run_now or set_enabled",
      "kind",
    );
  }
  if (params.kind === "set_enabled" && params.enabled === undefined) {
    throw new SchedulerCapabilityError(
      "validation",
      "set_enabled needs `enabled`: pass true to resume the task or false to pause it",
      "enabled",
    );
  }
  const clearFields = params.clearFields ?? [];
  if (clearFields.length === 0) return;
  const unknown = clearFields.filter((field) => !CLEARABLE_FIELDS.includes(field));
  if (unknown.length > 0) {
    throw new SchedulerCapabilityError(
      "validation",
      `unknown clearFields entries: ${unknown.join(", ")}. Allowed: ${CLEARABLE_FIELDS.join(", ")}`,
      "clearFields",
    );
  }
  if (params.kind !== "update") {
    throw new SchedulerCapabilityError(
      "validation",
      "clearFields only applies to kind 'update': an omitted field already keeps its value, and a new task has nothing to clear",
      "clearFields",
    );
  }
  const conflicting = clearFields.filter((field) =>
    CLEARED_KEYS[field].some((key) => (params as unknown as Record<string, unknown>)[key] !== undefined),
  );
  if (conflicting.length > 0) {
    throw new SchedulerCapabilityError(
      "validation",
      `field cannot be both set and cleared: ${conflicting.join(", ")}`,
      "clearFields",
    );
  }
}

function changeText(kind: ChangeKind, summary: string, source: string): string {
  const consequence =
    kind === "create" || kind === "update"
      ? "把这份摘要转告用户；如果其中出现「完整权限（full_access）」，必须原样复述那一行。"
      : "把结果告诉用户一句即可。";
  return `${summary}\n\n已生效（来源 ${source}，不需要二次确认）。${consequence}`;
}

export async function changeScheduledTask(
  scheduler: Pick<SchedulerCapability, "applyChange">,
  params: ScheduledTaskChangeParams,
  turn: PiWorkCallTurn,
) {
  const base: ChangeScheduledTaskDetails = {
    capability: "change_scheduled_task",
    kind: params.kind ?? null,
    taskId: params.taskId ?? null,
    task: null,
    runId: null,
    source: null,
    summary: null,
    nextRunAt: null,
    nextRunText: null,
  };
  try {
    assertChangeParams(params);
    const result = await scheduler.applyChange(params.kind, changePayloadOf(params) as never, turn.sessionId);
    const details: ChangeScheduledTaskDetails = {
      ...base,
      kind: result.kind,
      taskId: result.task?.id ?? params.taskId ?? null,
      task: result.task,
      runId: result.runId,
      source: result.source,
      summary: result.summary,
      nextRunAt: result.nextRunAt,
      nextRunText: result.nextRunText,
    };
    return {
      content: [{ type: "text" as const, text: changeText(result.kind, result.summary, result.source) }],
      details,
    };
  } catch (error) {
    return {
      content: [{ type: "text" as const, text: schedulerErrorText(error) }],
      details: { ...base, error: capabilityErrorCode(error) ?? "error" },
    };
  }
}
