import { describeCron } from "@/lib/shared/cron-human";
import type { Locale } from "@/lib/shared/i18n-dict";
import type { BackgroundPermissionMode } from "@/lib/shared/permission-mode";
import type { TaskNotification } from "@/lib/shared/notifications";
import type { SchedulerCapability, SchedulerErrorCode } from "@/lib/server/scheduler/capability";
import { SchedulerCapabilityError } from "@/lib/server/scheduler/capability";
import type { SchedulerOptions } from "@/lib/server/scheduler/options";
import type { ScheduledTask, TaskRun, TaskRunStatus } from "@/lib/server/scheduler/store";
import { truncate } from "./text";

export type SchedulerReadCapability = Pick<
  SchedulerCapability,
  "listTasks" | "getTask" | "listRuns" | "getOptions"
>;

export interface ScheduledTaskSummary {
  id: string;
  name: string;
  cron: string;
  scheduleText: string;
  enabled: boolean;
  timezone: string;
  nextRunAt: number | null;
  lastRunAt: number | null;
  lastRunStatus: TaskRunStatus | null;
}

export interface ScheduledTaskDetail {
  id: string;
  name: string;
  cron: string;
  scheduleText: string;
  enabled: boolean;
  cwd: string;
  prompt: string;
  provider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
  toolNames: string[] | null;
  permissionMode: BackgroundPermissionMode;
  maxLifetimeMs: number | null;
  timezone: string;
  notification: TaskNotification | null;
  createdAt: number;
  updatedAt: number;
  nextRunAt: number | null;
  lastRunAt: number | null;
  lastRunStatus: TaskRunStatus | null;
}

export interface TaskRunSummary {
  id: string;
  status: TaskRunStatus;
  startedAt: number;
  endedAt: number | null;
  durationMs: number | null;
  output: string;
  error: string | null;
  sessionId: string | null;
}

export type ActionErrorCode = SchedulerErrorCode | "internal";

export interface ListScheduledTasksDetails {
  action: "list_scheduled_tasks";
  tasks: ScheduledTaskSummary[];
  count: number;
  error?: ActionErrorCode;
  errorMessage?: string;
}

export interface GetScheduledTaskDetails {
  action: "get_scheduled_task";
  taskId: string;
  task: ScheduledTaskDetail | null;
  error?: ActionErrorCode;
  errorMessage?: string;
}

export interface ListTaskRunsDetails {
  action: "list_task_runs";
  taskId: string;
  runs: TaskRunSummary[];
  limit: number;
  count: number;
  error?: ActionErrorCode;
  errorMessage?: string;
}

export interface GetScheduledTaskOptionsDetails {
  action: "get_scheduled_task_options";
  cwd: string | null;
  withTools: boolean;
  options: SchedulerOptions | null;
  error?: ActionErrorCode;
  errorMessage?: string;
}

type TextResult<T> = { content: { type: "text"; text: string }[]; details: T };

function result<T>(text: string, details: T): TextResult<T> {
  return { content: [{ type: "text", text: truncate(text) }], details };
}

function failure<T extends { error?: ActionErrorCode; errorMessage?: string }>(
  details: T,
  error: unknown,
): TextResult<T> {
  const code: ActionErrorCode = error instanceof SchedulerCapabilityError ? error.code : "internal";
  const message = error instanceof Error ? error.message : String(error);
  return result(`Error: ${code}: ${message}`, { ...details, error: code, errorMessage: message });
}

function iso(ms: number | null): string {
  return ms === null ? "never" : new Date(ms).toISOString();
}

function scheduleText(cron: string): string {
  const described = describeCron(cron, "zh" as Locale);
  return described.text;
}

function summarizeTask(task: ScheduledTask): ScheduledTaskSummary {
  return {
    id: task.id,
    name: task.name,
    cron: task.cron,
    scheduleText: scheduleText(task.cron),
    enabled: task.enabled,
    timezone: task.timezone,
    nextRunAt: task.nextRunAt,
    lastRunAt: task.lastRunAt,
    lastRunStatus: task.lastRunStatus,
  };
}

function detailOf(task: ScheduledTask): ScheduledTaskDetail {
  return {
    id: task.id,
    name: task.name,
    cron: task.cron,
    scheduleText: scheduleText(task.cron),
    enabled: task.enabled,
    cwd: task.cwd,
    prompt: truncate(task.prompt),
    provider: task.provider,
    modelId: task.modelId,
    thinkingLevel: task.thinkingLevel,
    toolNames: task.toolNames,
    permissionMode: task.permissionMode,
    maxLifetimeMs: task.maxLifetimeMs,
    timezone: task.timezone,
    notification: task.notification,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    nextRunAt: task.nextRunAt,
    lastRunAt: task.lastRunAt,
    lastRunStatus: task.lastRunStatus,
  };
}

function summarizeRun(run: TaskRun): TaskRunSummary {
  return {
    id: run.id,
    status: run.status,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    durationMs: run.durationMs,
    output: truncate(run.replyText ?? ""),
    error: run.error,
    sessionId: run.sessionId,
  };
}

function notificationText(notification: TaskNotification | null): string {
  if (!notification) return "none";
  const channels = notification.channels.map((channel) => `${channel.type}:${channel.recipientId}`);
  return `${channels.join(", ") || "no channels"} (success=${notification.onSuccess} error=${notification.onError} timeout=${notification.onTimeout})`;
}

export async function listScheduledTasks(cap: SchedulerReadCapability): Promise<TextResult<ListScheduledTasksDetails>> {
  const base: ListScheduledTasksDetails = { action: "list_scheduled_tasks", tasks: [], count: 0 };
  try {
    const tasks = cap.listTasks().map(summarizeTask);
    const details: ListScheduledTasksDetails = { ...base, tasks, count: tasks.length };
    if (tasks.length === 0) {
      return result("No scheduled tasks. There are no scheduled tasks on this Pi Work instance.", details);
    }
    const lines = tasks.map((task, index) =>
      [
        `${index + 1}. ${task.name} (id=${task.id})`,
        `   enabled=${task.enabled} cron="${task.cron}" (${task.scheduleText}) timezone=${task.timezone}`,
        `   nextRunAt=${iso(task.nextRunAt)} lastRunAt=${iso(task.lastRunAt)} lastStatus=${task.lastRunStatus ?? "never"}`,
      ].join("\n"),
    );
    return result(`Scheduled tasks (${tasks.length}):\n${lines.join("\n")}`, details);
  } catch (error) {
    return failure(base, error);
  }
}

export async function getScheduledTask(
  cap: SchedulerReadCapability,
  taskId: string,
): Promise<TextResult<GetScheduledTaskDetails>> {
  const base: GetScheduledTaskDetails = { action: "get_scheduled_task", taskId, task: null };
  try {
    const task = cap.getTask(taskId);
    if (!task) {
      const message = `scheduled task not found: ${taskId}`;
      return {
        content: [{ type: "text", text: `Error: not_found: ${message}` }],
        details: { ...base, error: "not_found", errorMessage: message },
      };
    }
    const detail = detailOf(task);
    const lines = [
      `id: ${detail.id}`,
      `name: ${detail.name}`,
      `enabled: ${detail.enabled}`,
      `cron: ${detail.cron} (${detail.scheduleText})`,
      `timezone: ${detail.timezone}`,
      `nextRunAt: ${iso(detail.nextRunAt)}`,
      `lastRunAt: ${iso(detail.lastRunAt)}`,
      `lastRunStatus: ${detail.lastRunStatus ?? "never"}`,
      `cwd: ${detail.cwd}`,
      `model: ${detail.provider && detail.modelId ? `${detail.provider}/${detail.modelId}` : "session default"}`,
      `thinkingLevel: ${detail.thinkingLevel ?? "session default"}`,
      `tools: ${detail.toolNames ? detail.toolNames.join(", ") : "all"}`,
      `permissionMode: ${detail.permissionMode}`,
      `maxLifetimeMs: ${detail.maxLifetimeMs ?? "default"}`,
      `notification: ${notificationText(detail.notification)}`,
      `createdAt: ${iso(detail.createdAt)}`,
      `updatedAt: ${iso(detail.updatedAt)}`,
      "",
      `prompt:\n${detail.prompt}`,
    ];
    return result(lines.join("\n"), { ...base, task: detail });
  } catch (error) {
    return failure(base, error);
  }
}

export async function listTaskRuns(
  cap: SchedulerReadCapability,
  taskId: string,
  limit?: number,
): Promise<TextResult<ListTaskRunsDetails>> {
  const normalizedLimit = Math.min(Math.max(Math.trunc(limit ?? 10), 1), 50);
  const base: ListTaskRunsDetails = {
    action: "list_task_runs",
    taskId,
    runs: [],
    limit: normalizedLimit,
    count: 0,
  };
  try {
    const runs = cap.listRuns(taskId, normalizedLimit).map(summarizeRun);
    const details: ListTaskRunsDetails = { ...base, runs, count: runs.length };
    if (runs.length === 0) {
      return result(`No runs recorded for scheduled task ${taskId}.`, details);
    }
    const lines = runs.map((run, index) =>
      [
        `${index + 1}. ${run.id} status=${run.status} startedAt=${iso(run.startedAt)} endedAt=${iso(run.endedAt)} durationMs=${run.durationMs ?? "unknown"}`,
        `   sessionId=${run.sessionId ?? "none"}`,
        `   error=${run.error ?? "none"}`,
        `   output: ${run.output || "(empty)"}`,
      ].join("\n"),
    );
    return result(`Runs for scheduled task ${taskId} (${runs.length}):\n${lines.join("\n")}`, details);
  } catch (error) {
    return failure(base, error);
  }
}

function optionsText(options: SchedulerOptions): string {
  const models = options.models.available.map((model) => `${model.provider}/${model.id} (${model.name})`);
  const thinkingLines = Object.entries(options.models.thinkingLevels).map(
    ([key, levels]) => `  ${key}: ${levels.join(", ")}`,
  );
  const defaultModel = options.models.defaultModel
    ? `${options.models.defaultModel.provider}/${options.models.defaultModel.modelId}`
    : "none";
  const lines = [
    "Scheduled task options:",
    "",
    `models (${models.length}), default=${defaultModel}:`,
    ...(models.length ? models.map((model) => `  ${model}`) : ["  none"]),
    ...(options.errors.models ? [`  models probe failed: ${options.errors.models}`] : []),
    "",
    "thinkingLevels (key is provider:modelId):",
    ...(thinkingLines.length ? thinkingLines : ["  none"]),
    "",
    `permissionModes: ${options.permissionModes.values.join(", ")} (default=${options.permissionModes.default})`,
    options.permissionModes.default === "auto_deny"
      ? "default auto_deny means the scheduled run cannot approve anything on its own."
      : "",
    "",
    `serverTimezone: ${options.timezones.server}`,
    `commonTimezones: ${options.timezones.common.join(", ")}`,
    "",
    `allowedRoots: ${options.allowedRoots.join(", ") || "none"}`,
    options.cwd
      ? `cwdDefaultTools for ${options.cwd.path}: ${
          options.cwd.toolSelection === "all" ? "all" : options.cwd.toolSelection.join(", ") || "none"
        }`
      : "cwdDefaultTools: not requested (pass `cwd`)",
    options.tools === null
      ? options.errors.tools
        ? `tools: probe failed: ${options.errors.tools}`
        : "tools: not requested (pass withTools=true to load the tool list)"
      : `tools (${options.tools.length}): ${options.tools.map((tool) => tool.name).join(", ") || "none"}`,
  ];
  return lines.filter((line, index, all) => !(line === "" && all[index - 1] === "")).join("\n");
}

export async function getScheduledTaskOptions(
  cap: SchedulerReadCapability,
  input: { cwd?: string | null; withTools?: boolean } = {},
): Promise<TextResult<GetScheduledTaskOptionsDetails>> {
  const cwd = typeof input.cwd === "string" && input.cwd.trim() ? input.cwd : null;
  const withTools = input.withTools === true;
  const base: GetScheduledTaskOptionsDetails = {
    action: "get_scheduled_task_options",
    cwd,
    withTools,
    options: null,
  };
  try {
    const options = await cap.getOptions({ cwd, withTools });
    return result(optionsText(options), { ...base, options });
  } catch (error) {
    return failure(base, error);
  }
}
