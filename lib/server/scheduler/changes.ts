import { Cron } from "croner";
import { cronNextRuns, describeCron } from "@/lib/shared/cron-human";
import {
  DEFAULT_SANDBOX_POLICY,
  parseSandboxPolicyInput,
  readSandboxPolicyField,
  SANDBOX_POLICY_FIELD_SHAPE,
  type ApprovalPolicy,
  type SandboxMode,
  type SandboxPolicy,
} from "@/lib/shared/sandbox-policy";
import { describeNotification } from "@/lib/shared/notification-text";
import type { TaskNotification } from "@/lib/shared/notifications";
import { sanitizeNotification } from "../notifications";
import { getAllowedRoots, isPathAllowed } from "../file-access";
import { createLogger } from "../logger";
import { SchedulerCapabilityError } from "./errors";
import type { CreateTaskInput, ScheduledTask, UpdateTaskInput } from "./store";

const log = createLogger("scheduler-changes");

export const CHANGE_KINDS = ["create", "update", "delete", "run_now", "set_enabled"] as const;

export type ChangeKind = (typeof CHANGE_KINDS)[number];

export interface ChangePayloads {
  create: CreateTaskInput;
  update: UpdateTaskInput;
  delete: { id: string };
  run_now: { id: string };
  set_enabled: { id: string; enabled: boolean };
}

export interface ChangeResult {
  kind: ChangeKind;
  task: ScheduledTask | null;
  runId: string | null;
  source: string;
  summary: string;
  cronText: string | null;
  nextRunAt: number | null;
  nextRunText: string | null;
}

export interface ChangeDeps {
  getTask(id: string): ScheduledTask | null;
  listTasks(): ScheduledTask[];
  createTask(input: CreateTaskInput): ScheduledTask;
  updateTask(input: UpdateTaskInput): ScheduledTask;
  deleteTask(id: string): void;
  runNow(id: string): { runId: string };
  setEnabled(id: string, enabled: boolean): ScheduledTask;
  now(): number;
}

export function agentTaskSource(sessionId: string): string {
  return `agent:${sessionId}`;
}

const SANDBOX_MODE_TEXT: Record<SandboxMode, string> = {
  "read-only": "只读（read-only）—— 能读，不能写文件。",
  "workspace-write": "可写当前项目（workspace-write）—— 只能写会话工作目录和系统临时目录。",
  "full-access": "完全访问（full-access）—— 可以写到任何位置。",
};

const APPROVAL_TEXT: Record<ApprovalPolicy, string> = {
  ask: "需要更宽权限时先征求同意；无人可问时该次申请直接拒绝。",
  never: "从不征求同意，超出当前档位的申请直接拒绝。",
};

function sandboxPolicyText(policy: SandboxPolicy): string {
  return `${SANDBOX_MODE_TEXT[policy.mode]} ${APPROVAL_TEXT[policy.approval]}`;
}

function validation(field: string, message: string): never {
  throw new SchedulerCapabilityError("validation", message, field);
}

function requiredText(raw: unknown, field: string): string {
  if (typeof raw !== "string") validation(field, `${field} must be a string`);
  const value = (raw as string).trim();
  if (!value) validation(field, `${field} is required`);
  return value;
}

function optionalText(raw: unknown, field: string): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") validation(field, `${field} must be a string`);
  return raw.trim() || null;
}

function optionalToolNames(raw: unknown): string[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw) || !raw.every((name) => typeof name === "string")) {
    validation("toolNames", "toolNames must be an array of strings or null");
  }
  return raw as string[];
}

function optionalInteger(raw: unknown, field: string): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "number" || !Number.isInteger(raw)) validation(field, `${field} must be an integer`);
  return raw as number;
}

function sandboxPolicyOrNull(payload: Record<string, unknown>): SandboxPolicy | null {
  const raw = readSandboxPolicyField(payload);
  if (raw === undefined || raw === null) return null;
  const policy = parseSandboxPolicyInput(raw);
  if (!policy) validation("sandboxPolicy", `sandboxPolicy must be ${SANDBOX_POLICY_FIELD_SHAPE}`);
  return policy;
}

function timezoneOrUndefined(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string") validation("timezone", "timezone must be a string");
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: raw as string }).resolvedOptions().timeZone;
  } catch {
    validation("timezone", "timezone must be a valid IANA timezone");
  }
}

function notificationOrNull(raw: unknown): TaskNotification | null {
  if (raw === null || raw === undefined) return null;
  try {
    return sanitizeNotification(raw);
  } catch (error) {
    validation("notification", error instanceof Error ? error.message : String(error));
  }
}

function parseCron(raw: unknown): string {
  const value = requiredText(raw, "cron");
  try {
    new Cron(value);
  } catch (error) {
    validation("cron", `invalid cron expression: ${error instanceof Error ? error.message : String(error)}`);
  }
  return value;
}

function asObject(payload: unknown, kind: ChangeKind): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    validation("payload", `${kind} payload must be an object`);
  }
  return payload as Record<string, unknown>;
}

export function normalizeCreate(payload: unknown): CreateTaskInput {
  const raw = asObject(payload, "create");
  const provider = optionalText(raw.provider, "provider");
  const modelId = optionalText(raw.modelId, "modelId");
  if ((provider === null) !== (modelId === null)) validation("model", "provider and modelId must be given together");
  return {
    name: requiredText(raw.name, "name"),
    cron: parseCron(raw.cron),
    cwd: requiredText(raw.cwd, "cwd"),
    prompt: requiredText(raw.prompt, "prompt"),
    enabled: raw.enabled === undefined ? undefined : Boolean(raw.enabled),
    provider,
    modelId,
    thinkingLevel: optionalText(raw.thinkingLevel, "thinkingLevel"),
    toolNames: optionalToolNames(raw.toolNames),
    sandboxPolicy: sandboxPolicyOrNull(raw) ?? undefined,
    maxLifetimeMs: optionalInteger(raw.maxLifetimeMs, "maxLifetimeMs"),
    timezone: timezoneOrUndefined(raw.timezone),
    notification: notificationOrNull(raw.notification),
  };
}

export function normalizeUpdate(payload: unknown): UpdateTaskInput {
  const raw = asObject(payload, "update");
  const patch: UpdateTaskInput = { id: requiredText(raw.id, "id") };
  if (raw.name !== undefined) patch.name = requiredText(raw.name, "name");
  if (raw.cron !== undefined) patch.cron = parseCron(raw.cron);
  if (raw.cwd !== undefined) patch.cwd = requiredText(raw.cwd, "cwd");
  if (raw.prompt !== undefined) patch.prompt = requiredText(raw.prompt, "prompt");
  if (raw.enabled !== undefined) patch.enabled = Boolean(raw.enabled);
  if ((raw.provider !== undefined) !== (raw.modelId !== undefined)) {
    validation("model", "provider and modelId must be given together");
  }
  const provider = raw.provider === undefined ? undefined : optionalText(raw.provider, "provider");
  const modelId = raw.modelId === undefined ? undefined : optionalText(raw.modelId, "modelId");
  if (provider !== undefined && (provider === null) !== (modelId === null)) {
    validation("model", "provider and modelId must be given together");
  }
  if (provider !== undefined) patch.provider = provider;
  if (modelId !== undefined) patch.modelId = modelId;
  if (raw.thinkingLevel !== undefined) patch.thinkingLevel = optionalText(raw.thinkingLevel, "thinkingLevel");
  if (raw.toolNames !== undefined) patch.toolNames = optionalToolNames(raw.toolNames);
  const sandboxPolicy = sandboxPolicyOrNull(raw);
  if (sandboxPolicy) patch.sandboxPolicy = sandboxPolicy;
  if (raw.maxLifetimeMs !== undefined) patch.maxLifetimeMs = optionalInteger(raw.maxLifetimeMs, "maxLifetimeMs");
  if (raw.timezone !== undefined) patch.timezone = timezoneOrUndefined(raw.timezone);
  if (raw.notification !== undefined) patch.notification = notificationOrNull(raw.notification);
  return patch;
}

function normalizeSetEnabled(payload: unknown): ChangePayloads["set_enabled"] {
  const raw = asObject(payload, "set_enabled");
  if (typeof raw.enabled !== "boolean") validation("enabled", "enabled must be a boolean");
  return { id: requiredText(raw.id, "id"), enabled: raw.enabled as boolean };
}

function normalizeId(payload: unknown, kind: ChangeKind): ChangePayloads["delete"] {
  return { id: requiredText(asObject(payload, kind).id, "id") };
}

export function normalizeChangePayload(kind: ChangeKind, payload: unknown): ChangePayloads[ChangeKind] {
  switch (kind) {
    case "create":
      return normalizeCreate(payload);
    case "update":
      return normalizeUpdate(payload);
    case "delete":
    case "run_now":
      return normalizeId(payload, kind);
    case "set_enabled":
      return normalizeSetEnabled(payload);
  }
}

function targetIdOf(kind: ChangeKind, payload: ChangePayloads[ChangeKind]): string | null {
  if (kind === "create") return null;
  return (payload as { id: string }).id;
}

function pad(value: string): string {
  return value.padStart(2, "0");
}

function momentParts(at: number, timezone: string): { day: string; time: string; weekday: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(at);
  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const hour = pick("hour") === "24" ? "00" : pick("hour");
  return {
    day: `${pick("year")}-${pick("month")}-${pick("day")}`,
    time: `${pad(hour)}:${pad(pick("minute"))}`,
    weekday: pick("weekday"),
  };
}

const WEEKDAY_ZH: Record<string, string> = {
  Sun: "周日",
  Mon: "周一",
  Tue: "周二",
  Wed: "周三",
  Thu: "周四",
  Fri: "周五",
  Sat: "周六",
};

export function formatMoment(at: number, timezone: string, now = Date.now()): string {
  const target = momentParts(at, timezone);
  const today = momentParts(now, timezone);
  const tomorrow = momentParts(now + 24 * 60 * 60 * 1000, timezone);
  const relative =
    target.day === today.day
      ? "今天"
      : target.day === tomorrow.day
        ? "明天"
        : WEEKDAY_ZH[target.weekday] ?? target.weekday;
  return `${relative} ${target.time}（${target.day} ${target.time} ${timezone}）`;
}

function cronLine(cron: string): string {
  const described = describeCron(cron);
  const human = described.readable ? described.text : cron;
  return `${human}（cron: ${cron}）`;
}

function modelLine(provider: string | null, modelId: string | null, thinkingLevel: string | null): string {
  const model = provider && modelId ? `${provider}/${modelId}` : "未指定（跟随默认模型）";
  return thinkingLevel ? `${model}，推理档位 ${thinkingLevel}` : model;
}

const CLEAR_MODEL = "清空（跟随默认模型）";
const CLEAR_THINKING_LEVEL = "清空（用模型默认）";
const CLEAR_TOOL_NAMES = "清空（回到全部工具）";
const CLEAR_MAX_LIFETIME = "清空（回到默认 2 小时）";
const CLEAR_NOTIFICATION = "清空（运行结束不再通知）";

function modelTarget(provider: string | null, modelId: string | null): string {
  if (provider === null && modelId === null) return CLEAR_MODEL;
  return provider && modelId ? `${provider}/${modelId}` : "未指定（跟随默认模型）";
}

function toolNamesText(names: string[] | null): string {
  return names === null ? "全部工具" : names.join(", ") || "（空集）";
}

function toolNamesTarget(names: string[] | null): string {
  return names === null ? CLEAR_TOOL_NAMES : toolNamesText(names);
}

function lifetimeText(ms: number | null): string {
  if (ms === null) return "默认（2 小时）";
  if (ms % 60_000 === 0) return `${ms / 60_000} 分钟`;
  return `${ms} 毫秒`;
}

function lifetimeTarget(ms: number | null): string {
  return ms === null ? CLEAR_MAX_LIFETIME : lifetimeText(ms);
}

function notificationText(notification: TaskNotification | null): string {
  return describeNotification(notification, "zh");
}

function notificationTarget(notification: TaskNotification | null): string {
  return notification === null ? CLEAR_NOTIFICATION : notificationText(notification);
}

function clipForSummary(text: string, max = 200): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
}

interface Described {
  summary: string;
  cronText: string | null;
  nextRunAt: number | null;
  nextRunText: string | null;
}

const DEFAULT_MARK = "【默认】";

function factLabel(name: string, isDefault: boolean): string {
  return isDefault ? `${name}${DEFAULT_MARK}` : name;
}

function describeCreate(payload: CreateTaskInput, now: number): Described {
  const timezone = payload.timezone ?? "UTC";
  const nextRunAt = payload.enabled === false ? null : cronNextRuns(payload.cron, 1, timezone, new Date(now))[0] ?? null;
  const nextRunText = nextRunAt === null ? "已停用，暂无下次运行时间" : formatMoment(nextRunAt, timezone, now);
  const sandboxPolicy = payload.sandboxPolicy ?? DEFAULT_SANDBOX_POLICY;
  const defaults = {
    timezone: payload.timezone === undefined,
    model: payload.provider == null && payload.modelId == null,
    thinkingLevel: payload.thinkingLevel == null,
    toolNames: payload.toolNames == null,
    sandboxPolicy: payload.sandboxPolicy === undefined,
    maxLifetimeMs: payload.maxLifetimeMs == null,
    notification: payload.notification == null,
  };
  const lines = [
    "【定时任务 · 新建】",
    `名称：${payload.name}`,
    `调度：${cronLine(payload.cron)}`,
    `${factLabel("时区", defaults.timezone)}：${timezone}`,
    `下次运行：${nextRunText}（时间戳 ${nextRunAt ?? "-"}）`,
    `工作目录：${payload.cwd}`,
    `${factLabel("模型", defaults.model)}：${modelLine(payload.provider ?? null, payload.modelId ?? null, payload.thinkingLevel ?? null)}`,
    `${factLabel("工具集", defaults.toolNames)}：${toolNamesText(payload.toolNames ?? null)}`,
    `${factLabel("权限", defaults.sandboxPolicy)}：${sandboxPolicyText(sandboxPolicy)}`,
    `${factLabel("超时", defaults.maxLifetimeMs)}：${payload.maxLifetimeMs == null ? "2 小时" : lifetimeText(payload.maxLifetimeMs)}`,
    `${factLabel("通知", defaults.notification)}：${notificationText(payload.notification ?? null)}`,
    `任务内容：${clipForSummary(payload.prompt)}`,
  ];
  if (Object.values(defaults).some(Boolean)) {
    lines.push(`标${DEFAULT_MARK}的项是调用方没有指定、按默认值落库的；要改哪一项直接说。`);
  }
  return { summary: lines.join("\n"), cronText: describeCron(payload.cron).text, nextRunAt, nextRunText };
}

function describeUpdate(payload: UpdateTaskInput, task: ScheduledTask, now: number): Described {
  const timezone = payload.timezone ?? task.timezone;
  const cron = payload.cron ?? task.cron;
  const changed: string[] = [];
  if (payload.name !== undefined) changed.push(`名称：${task.name} → ${payload.name}`);
  if (payload.cron !== undefined) changed.push(`调度：${cronLine(task.cron)} → ${cronLine(payload.cron)}`);
  if (payload.cwd !== undefined) changed.push(`工作目录：${task.cwd} → ${payload.cwd}`);
  if (payload.prompt !== undefined) changed.push(`任务内容：${clipForSummary(task.prompt, 60)} → ${clipForSummary(payload.prompt, 60)}`);
  if (payload.enabled !== undefined) {
    changed.push(`状态：${task.enabled ? "启用" : "停用"} → ${payload.enabled ? "启用" : "停用"}`);
  }
  if (payload.provider !== undefined || payload.modelId !== undefined) {
    const provider = payload.provider === undefined ? task.provider : payload.provider;
    const modelId = payload.modelId === undefined ? task.modelId : payload.modelId;
    changed.push(`模型：${modelLine(task.provider, task.modelId, null)} → ${modelTarget(provider, modelId)}`);
  }
  if (payload.thinkingLevel !== undefined) {
    changed.push(`推理档位：${task.thinkingLevel ?? "未指定"} → ${payload.thinkingLevel ?? CLEAR_THINKING_LEVEL}`);
  }
  if (payload.toolNames !== undefined) {
    changed.push(`工具集：${toolNamesText(task.toolNames)} → ${toolNamesTarget(payload.toolNames)}`);
  }
  if (payload.sandboxPolicy !== undefined) {
    changed.push(`权限：${sandboxPolicyText(task.sandboxPolicy)} → ${sandboxPolicyText(payload.sandboxPolicy)}`);
  }
  if (payload.maxLifetimeMs !== undefined) {
    changed.push(`超时：${lifetimeText(task.maxLifetimeMs)} → ${lifetimeTarget(payload.maxLifetimeMs)}`);
  }
  if (payload.timezone !== undefined) changed.push(`时区：${task.timezone} → ${timezone}`);
  if (payload.notification !== undefined) {
    changed.push(`通知：${notificationText(task.notification)} → ${notificationTarget(payload.notification)}`);
  }
  const enabled = payload.enabled ?? task.enabled;
  const nextRunAt = enabled ? cronNextRuns(cron, 1, timezone, new Date(now))[0] ?? null : null;
  const nextRunText = nextRunAt === null ? "已停用，暂无下次运行时间" : formatMoment(nextRunAt, timezone, now);
  const lines = [
    "【定时任务 · 修改】",
    `任务：${task.name}（id ${task.id}）`,
    ...changed.map((line) => `变更：${line}`),
    `调度：${cronLine(cron)}`,
    `下次运行：${nextRunText}`,
    "未列出的字段保持原值。",
  ];
  return { summary: lines.join("\n"), cronText: describeCron(cron).text, nextRunAt, nextRunText };
}

function describeSetEnabled(task: ScheduledTask, enabled: boolean, now: number): Described {
  const nextRunAt = enabled ? cronNextRuns(task.cron, 1, task.timezone, new Date(now))[0] ?? null : null;
  const lines = [
    enabled ? "【定时任务 · 恢复】" : "【定时任务 · 暂停】",
    `任务：${task.name}（id ${task.id}）`,
    enabled
      ? "状态：停用 → 启用。恢复后按原调度自动触发。"
      : "状态：启用 → 停用。停用后不再自动触发，已排好的唤醒会被取消。",
  ];
  return {
    summary: lines.join("\n"),
    cronText: describeCron(task.cron).text,
    nextRunAt,
    nextRunText: nextRunAt === null ? "已停用，暂无下次运行时间" : formatMoment(nextRunAt, task.timezone, now),
  };
}

function describeExisting(kind: ChangeKind, task: ScheduledTask, now: number): Described {
  const nextRunAt = cronNextRuns(task.cron, 1, task.timezone, new Date(now))[0] ?? null;
  const nextRunText = nextRunAt === null ? "暂无下次运行时间" : formatMoment(nextRunAt, task.timezone, now);
  const header = kind === "delete" ? "【定时任务 · 删除】" : "【定时任务 · 立即运行】";
  const action =
    kind === "delete" ? "任务与全部运行记录已删除，无法恢复。" : "已立刻执行一次：会消耗一次模型调用，且不改变下次运行时间。";
  const lines = [
    header,
    `任务：${task.name}（id ${task.id}）`,
    `调度：${cronLine(task.cron)}`,
    `下次运行：${nextRunText}`,
    action,
  ];
  return { summary: lines.join("\n"), cronText: describeCron(task.cron).text, nextRunAt, nextRunText };
}

function nameExistsError(existing: ScheduledTask): SchedulerCapabilityError {
  const cadence = describeCron(existing.cron);
  return new SchedulerCapabilityError(
    "name_exists",
    `已存在同名任务「${existing.name}」（id ${existing.id}，节奏：${cadence.readable ? cadence.text : existing.cron}）。请换一个名字，或直接修改已有任务。`,
    "name",
  );
}

async function assertCwdAllowed(cwd: string): Promise<void> {
  const roots = await getAllowedRoots();
  if (isPathAllowed(cwd, roots)) return;
  throw new SchedulerCapabilityError(
    "validation",
    `cwd is outside the allowed workspaces: ${cwd}. Allowed roots: ${[...roots].join(", ") || "(none)"}`,
    "cwd",
  );
}

export async function applyChange(
  deps: ChangeDeps,
  sessionId: string,
  kind: ChangeKind,
  payload: unknown,
): Promise<ChangeResult> {
  if (!CHANGE_KINDS.includes(kind)) {
    throw new SchedulerCapabilityError("validation", `unknown change kind: ${String(kind)}`);
  }
  const normalized = normalizeChangePayload(kind, payload);
  if (kind === "create") await assertCwdAllowed((normalized as CreateTaskInput).cwd);
  if (kind === "update") {
    const cwd = (normalized as UpdateTaskInput).cwd;
    if (cwd !== undefined) await assertCwdAllowed(cwd);
  }

  const targetId = targetIdOf(kind, normalized);
  const target = targetId === null ? null : deps.getTask(targetId);
  if (targetId !== null && !target) {
    throw new SchedulerCapabilityError("not_found", `Scheduled task not found: ${targetId}`);
  }
  if (kind === "create") {
    const name = (normalized as CreateTaskInput).name;
    const clash = deps.listTasks().find((task) => task.name === name);
    if (clash) throw nameExistsError(clash);
  }

  const now = deps.now();
  let described: Described;
  const source = agentTaskSource(sessionId);

  switch (kind) {
    case "create": {
      const input = normalized as CreateTaskInput;
      described = describeCreate(input, now);
      const task = deps.createTask({ ...input, source });
      log.info("task created from agent call", { id: task.id, source });
      return { kind, task, runId: null, source, ...described };
    }
    case "update": {
      described = describeUpdate(normalized as UpdateTaskInput, target!, now);
      const task = deps.updateTask(normalized as UpdateTaskInput);
      log.info("task updated from agent call", { id: task.id, source });
      return { kind, task, runId: null, source, ...described };
    }
    case "delete": {
      described = describeExisting(kind, target!, now);
      deps.deleteTask((normalized as ChangePayloads["delete"]).id);
      log.info("task deleted from agent call", { id: targetId, source });
      return { kind, task: null, runId: null, source, ...described };
    }
    case "run_now": {
      described = describeExisting(kind, target!, now);
      const { runId } = deps.runNow((normalized as ChangePayloads["run_now"]).id);
      log.info("task run triggered from agent call", { id: targetId, runId, source });
      return { kind, task: target, runId, source, ...described };
    }
    case "set_enabled": {
      const payload = normalized as ChangePayloads["set_enabled"];
      described = describeSetEnabled(target!, payload.enabled, now);
      const task = deps.setEnabled(payload.id, payload.enabled);
      log.info("task enabled state changed from agent call", { id: payload.id, enabled: payload.enabled, source });
      return { kind, task, runId: null, source, ...described };
    }
  }
}
