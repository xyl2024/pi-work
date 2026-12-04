import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import { SchedulerCapabilityError } from "@/lib/server/scheduler/errors";
import { formatMoment } from "@/lib/server/scheduler/proposals";
import { describeCron, cronNextRuns } from "@/lib/shared/cron-human";
import type { ProposalKind, ProposalPayloads } from "@/lib/server/scheduler/proposals";
import type { ScheduledTask } from "@/lib/server/scheduler/store";

export interface PiWorkCallTurn {
  sessionId: string;
  userMessageTimestamps: readonly number[];
}

type SchedulerWriter = Pick<SchedulerCapability, "proposeChange" | "commitProposal">;

type ClearableField = "model" | "thinkingLevel" | "toolNames" | "maxLifetimeMs" | "notification";

const CLEARABLE_FIELDS: readonly ClearableField[] = ["model", "thinkingLevel", "toolNames", "maxLifetimeMs", "notification"];

const CLEARED_KEYS: Record<ClearableField, readonly (keyof ProposalPayloads["update"])[]> = {
  model: ["provider", "modelId"],
  thinkingLevel: ["thinkingLevel"],
  toolNames: ["toolNames"],
  maxLifetimeMs: ["maxLifetimeMs"],
  notification: ["notification"],
};

export interface SchedulerProposalParams {
  kind?: ProposalKind;
  taskId?: string;
  proposeId?: string;
  name?: string;
  cron?: string;
  cwd?: string;
  prompt?: string;
  provider?: string;
  modelId?: string;
  thinkingLevel?: string;
  toolNames?: string[];
  permissionMode?: string;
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

export interface ProposeScheduledTaskChangeDetails {
  capability: "propose_scheduled_task_change";
  kind: ProposalKind | null;
  proposeId: string;
  summary: string;
  cronText: string | null;
  nextRunAt: number | null;
  nextRunText: string | null;
  expiresAt: number;
  error?: string;
}

export interface CommitScheduledTaskChangeDetails {
  capability: "commit_scheduled_task_change";
  proposeId: string;
  kind: ProposalKind | null;
  taskId: string | null;
  task: ScheduledTask | null;
  runId: string | null;
  source: string | null;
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

function asPermissionMode(raw: string | undefined): "full_access" | "auto_deny" | undefined {
  if (raw === "full_access" || raw === "auto_deny") return raw;
  return undefined;
}

function createPayload(params: SchedulerProposalParams): ProposalPayloads["create"] {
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
    permissionMode: asPermissionMode(params.permissionMode),
    maxLifetimeMs: params.maxLifetimeMs ?? null,
    timezone: params.timezone,
    notification: params.notification as ProposalPayloads["create"]["notification"],
  };
}

function updatePayload(params: SchedulerProposalParams): ProposalPayloads["update"] {
  const patch: ProposalPayloads["update"] = { id: params.taskId ?? "" };
  if (params.name !== undefined) patch.name = params.name;
  if (params.cron !== undefined) patch.cron = params.cron;
  if (params.cwd !== undefined) patch.cwd = params.cwd;
  if (params.prompt !== undefined) patch.prompt = params.prompt;
  if (params.provider !== undefined) patch.provider = params.provider;
  if (params.modelId !== undefined) patch.modelId = params.modelId;
  if (params.thinkingLevel !== undefined) patch.thinkingLevel = params.thinkingLevel;
  if (params.toolNames !== undefined) patch.toolNames = params.toolNames;
  if (params.permissionMode !== undefined) patch.permissionMode = asPermissionMode(params.permissionMode);
  if (params.maxLifetimeMs !== undefined) patch.maxLifetimeMs = params.maxLifetimeMs;
  if (params.timezone !== undefined) patch.timezone = params.timezone;
  if (params.notification !== undefined) patch.notification = params.notification as ProposalPayloads["update"]["notification"];
  for (const field of params.clearFields ?? []) {
    for (const key of CLEARED_KEYS[field]) {
      (patch as unknown as Record<string, unknown>)[key] = null;
    }
  }
  return patch;
}

function assertProposalParams(params: SchedulerProposalParams): void {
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
    CLEARED_KEYS[field].some((key) => (params as Record<string, unknown>)[key] !== undefined),
  );
  if (conflicting.length > 0) {
    throw new SchedulerCapabilityError(
      "validation",
      `field cannot be both set and cleared: ${conflicting.join(", ")}`,
      "clearFields",
    );
  }
}

function assertProposalShape(params: SchedulerProposalParams): void {
  if (params.kind === "update" && params.enabled !== undefined) {
    throw new SchedulerCapabilityError(
      "validation",
      "update does not change the enabled state: use kind 'set_enabled' to pause or resume a task",
      "enabled",
    );
  }
  if (params.kind === "set_enabled" && params.enabled === undefined) {
    throw new SchedulerCapabilityError(
      "validation",
      "set_enabled needs `enabled`: pass true to resume the task or false to pause it",
      "enabled",
    );
  }
}

function proposeByKind(scheduler: SchedulerWriter, params: SchedulerProposalParams) {
  const taskId = params.taskId ?? "";
  switch (params.kind) {
    case "create":
      return scheduler.proposeChange("create", createPayload(params));
    case "update":
      return scheduler.proposeChange("update", updatePayload(params));
    case "delete":
      return scheduler.proposeChange("delete", { id: taskId });
    case "run_now":
      return scheduler.proposeChange("run_now", { id: taskId });
    case "set_enabled":
      return scheduler.proposeChange("set_enabled", { id: taskId, enabled: params.enabled as boolean });
    default:
      return Promise.reject(
        new SchedulerCapabilityError("validation", "kind is required: create, update, delete, run_now or set_enabled", "kind"),
      );
  }
}

function nextRunLine(task: ScheduledTask): string {
  const from = task.nextRunAt ?? cronNextRuns(task.cron, 1, task.timezone)[0] ?? null;
  const cadence = describeCron(task.cron);
  const human = cadence.readable ? cadence.text : task.cron;
  if (from === null) return `${human}，暂无下次运行时间`;
  return `${human}，下次运行 ${formatMoment(from, task.timezone)}`;
}

function commitText(result: { kind: ProposalKind; task: ScheduledTask | null; runId: string | null; source: string }): string {
  if (result.kind === "delete") return `已删除定时任务（来源 ${result.source}）。`;
  if (result.kind === "run_now") return `已立即运行定时任务「${result.task?.name ?? ""}」，run id ${result.runId ?? "-"}。`;
  const task = result.task;
  if (!task) return `已提交（来源 ${result.source}）。`;
  const action = result.kind === "create" ? "已创建" : result.kind === "update" ? "已更新" : "已调整";
  return `${action}定时任务「${task.name}」（id ${task.id}）：${nextRunLine(task)}。来源：${result.source}。`;
}

export async function proposeScheduledTaskChange(scheduler: SchedulerWriter, params: SchedulerProposalParams) {
  try {
    assertProposalParams(params);
    assertProposalShape(params);
    const ticket = await proposeByKind(scheduler, params);
    const details: ProposeScheduledTaskChangeDetails = {
      capability: "propose_scheduled_task_change",
      kind: ticket.kind,
      proposeId: ticket.proposeId,
      summary: ticket.summary,
      cronText: ticket.cronText,
      nextRunAt: ticket.nextRunAt,
      nextRunText: ticket.nextRunText,
      expiresAt: ticket.expiresAt,
    };
    const text = `${ticket.summary}\n\nproposeId: ${ticket.proposeId}\n把上面这份摘要逐行完整转述给用户：不要压缩成一句，不要省掉权限档位那一行。等用户答复之后再调用 commit_scheduled_task_change；用户否决就不要提交，也不要立刻重提同一个任务。`;
    return { content: [{ type: "text" as const, text }], details };
  } catch (error) {
    const details: ProposeScheduledTaskChangeDetails = {
      capability: "propose_scheduled_task_change",
      kind: params.kind ?? null,
      proposeId: "",
      summary: "",
      cronText: null,
      nextRunAt: null,
      nextRunText: null,
      expiresAt: 0,
      error: capabilityErrorCode(error) ?? "error",
    };
    return { content: [{ type: "text" as const, text: schedulerErrorText(error) }], details };
  }
}

export interface CommitScheduledTaskChangeParams {
  proposeId?: string;
}

export function commitScheduledTaskChange(
  scheduler: SchedulerWriter,
  params: CommitScheduledTaskChangeParams,
  turn: PiWorkCallTurn,
) {
  const proposeId = params.proposeId ?? "";
  try {
    const result = scheduler.commitProposal(proposeId, {
      sessionId: turn.sessionId,
      userMessageTimestamps: turn.userMessageTimestamps,
    });
    const details: CommitScheduledTaskChangeDetails = {
      capability: "commit_scheduled_task_change",
      proposeId,
      kind: result.kind,
      taskId: result.task?.id ?? null,
      task: result.task,
      runId: result.runId,
      source: result.source,
    };
    return { content: [{ type: "text" as const, text: commitText(result) }], details };
  } catch (error) {
    const details: CommitScheduledTaskChangeDetails = {
      capability: "commit_scheduled_task_change",
      proposeId,
      kind: null,
      taskId: null,
      task: null,
      runId: null,
      source: null,
      error: capabilityErrorCode(error) ?? "error",
    };
    return { content: [{ type: "text" as const, text: schedulerErrorText(error) }], details };
  }
}
