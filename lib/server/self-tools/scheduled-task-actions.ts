import { describeCron } from "@/lib/shared/cron-human";
import { describeNotification } from "@/lib/shared/notification-text";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { TaskNotification } from "@/lib/shared/notifications";
import type { SchedulerCapability, SchedulerErrorCode } from "@/lib/server/scheduler/capability";
import { SchedulerCapabilityError } from "@/lib/server/scheduler/capability";
import type {
  SchedulerModelCatalog,
  SchedulerToolOption,
  SchedulerWorkspaceCatalog,
} from "@/lib/server/scheduler/options";
import type { ScheduledTask, TaskRun, TaskRunStatus } from "@/lib/server/scheduler/store";
import { truncate } from "./text";

export type SchedulerReadCapability = Pick<
  SchedulerCapability,
  "listTasks" | "getTask" | "listRuns" | "listModels" | "listWorkspaces" | "listTools"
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
  sandboxPolicy: SandboxPolicy;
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
  capability: "list_scheduled_tasks";
  tasks: ScheduledTaskSummary[];
  count: number;
  error?: ActionErrorCode;
  errorMessage?: string;
}

export interface GetScheduledTaskDetails {
  capability: "get_scheduled_task";
  taskId: string;
  task: ScheduledTaskDetail | null;
  error?: ActionErrorCode;
  errorMessage?: string;
}

export interface ListTaskRunsDetails {
  capability: "list_task_runs";
  taskId: string;
  runs: TaskRunSummary[];
  limit: number;
  count: number;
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
  return describeCron(cron, "en").text;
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
    sandboxPolicy: task.sandboxPolicy,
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
  return describeNotification(notification, "en");
}

export async function listScheduledTasks(cap: SchedulerReadCapability): Promise<TextResult<ListScheduledTasksDetails>> {
  const base: ListScheduledTasksDetails = { capability: "list_scheduled_tasks", tasks: [], count: 0 };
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
  const base: GetScheduledTaskDetails = { capability: "get_scheduled_task", taskId, task: null };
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
      `sandbox: ${detail.sandboxPolicy.mode} (approval: ${detail.sandboxPolicy.approval})`,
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
    capability: "list_task_runs",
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

export interface ListModelsDetails {
  capability: "list_models";
  models: SchedulerModelCatalog["available"];
  defaultModel: SchedulerModelCatalog["defaultModel"];
  thinkingLevels: SchedulerModelCatalog["thinkingLevels"];
  count: number;
  error?: ActionErrorCode;
  errorMessage?: string;
}

export interface ListWorkspacesDetails {
  capability: "list_workspaces";
  serverCwd: string;
  workspaces: SchedulerWorkspaceCatalog["roots"];
  count: number;
  error?: ActionErrorCode;
  errorMessage?: string;
}

export interface ListToolsDetails {
  capability: "list_tools";
  cwd: string;
  tools: SchedulerToolOption[];
  count: number;
  error?: ActionErrorCode;
  errorMessage?: string;
}

function modelsText(catalog: SchedulerModelCatalog): string {
  const defaultModel = catalog.defaultModel
    ? `${catalog.defaultModel.provider}/${catalog.defaultModel.modelId}`
    : "none";
  const lines = catalog.available.map((model) => {
    const levels = catalog.thinkingLevels[`${model.provider}:${model.id}`] ?? [];
    const mark = defaultModel === `${model.provider}/${model.id}` ? " (default)" : "";
    return `${model.provider}/${model.id} — ${model.name}${mark}; thinkingLevels: ${levels.join(", ") || "none"}`;
  });
  const header = `Models (${catalog.available.length}), default=${defaultModel}:`;
  return lines.length ? `${header}\n${lines.join("\n")}` : `${header}\nnone available`;
}

export async function listModels(cap: Pick<SchedulerCapability, "listModels">): Promise<TextResult<ListModelsDetails>> {
  const base: ListModelsDetails = {
    capability: "list_models",
    models: [],
    defaultModel: null,
    thinkingLevels: {},
    count: 0,
  };
  try {
    const { catalog, error } = await cap.listModels();
    const details: ListModelsDetails = {
      ...base,
      models: catalog.available,
      defaultModel: catalog.defaultModel,
      thinkingLevels: catalog.thinkingLevels,
      count: catalog.available.length,
    };
    if (error) return result(`Error [internal]: models probe failed: ${error}`, { ...details, error: "internal", errorMessage: error });
    return result(modelsText(catalog), details);
  } catch (error) {
    return failure(base, error);
  }
}

function workspacesText(catalog: SchedulerWorkspaceCatalog): string {
  if (catalog.roots.length === 0) return `No workspaces allowed. Server cwd: ${catalog.serverCwd}.`;
  const lines = catalog.roots.map((root) => {
    const tools = root.defaultTools === "all" ? "all" : root.defaultTools.join(", ") || "none";
    return `${root.path}${root.isServerCwd ? " (server cwd)" : ""}; default tools: ${tools}`;
  });
  return `Workspaces (${catalog.roots.length}):\n${lines.join("\n")}`;
}

export async function listWorkspaces(
  cap: Pick<SchedulerCapability, "listWorkspaces">,
): Promise<TextResult<ListWorkspacesDetails>> {
  const base: ListWorkspacesDetails = {
    capability: "list_workspaces",
    serverCwd: process.cwd(),
    workspaces: [],
    count: 0,
  };
  try {
    const catalog = await cap.listWorkspaces();
    const details: ListWorkspacesDetails = {
      ...base,
      serverCwd: catalog.serverCwd,
      workspaces: catalog.roots,
      count: catalog.roots.length,
    };
    return result(workspacesText(catalog), details);
  } catch (error) {
    return failure(base, error);
  }
}

export async function listTools(
  cap: Pick<SchedulerCapability, "listTools">,
  cwd: string,
): Promise<TextResult<ListToolsDetails>> {
  const base: ListToolsDetails = { capability: "list_tools", cwd, tools: [], count: 0 };
  try {
    const { tools, error } = await cap.listTools(cwd);
    const details: ListToolsDetails = { ...base, tools, count: tools.length };
    if (error) return result(`Error [internal]: tools probe failed: ${error}`, { ...details, error: "internal", errorMessage: error });
    const names = tools.map((tool) => tool.name);
    return result(`Tools for ${cwd} (${names.length}): ${names.join(", ") || "none"}`, details);
  } catch (error) {
    return failure(base, error);
  }
}
