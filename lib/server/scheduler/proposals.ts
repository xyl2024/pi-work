import { createHash } from "node:crypto";
import { Cron } from "croner";
import { cronNextRuns, describeCron } from "@/lib/shared/cron-human";
import {
  DEFAULT_BACKGROUND_PERMISSION_MODE,
  isBackgroundPermissionMode,
  type BackgroundPermissionMode,
} from "@/lib/shared/permission-mode";
import { describeNotification } from "@/lib/shared/notification-text";
import type { TaskNotification } from "@/lib/shared/notifications";
import { sanitizeNotification } from "../notifications";
import { getAllowedRoots, isPathAllowed } from "../file-access";
import { createLogger } from "../logger";
import { SchedulerCapabilityError } from "./errors";
import type { CreateTaskInput, ScheduledTask, UpdateTaskInput } from "./store";

const log = createLogger("scheduler-proposals");

export const PROPOSAL_KINDS = ["create", "update", "delete", "run_now", "set_enabled"] as const;

export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

export const PROPOSAL_TTL_MS = 30 * 60 * 1000;

export interface ProposalPayloads {
  create: CreateTaskInput;
  update: UpdateTaskInput;
  delete: { id: string };
  run_now: { id: string };
  set_enabled: { id: string; enabled: boolean };
}

export interface ProposalTicket {
  proposeId: string;
  kind: ProposalKind;
  targetId: string | null;
  proposedAt: number;
  expiresAt: number;
  payload: ProposalPayloads[ProposalKind];
  summary: string;
  cronText: string | null;
  nextRunAt: number | null;
  nextRunText: string | null;
}

export interface CommitProposalOptions {
  sessionId: string;
  userMessageTimestamps: readonly number[];
  payload?: unknown;
}

export interface CommitProposalResult {
  kind: ProposalKind;
  task: ScheduledTask | null;
  runId: string | null;
  source: string;
}

export interface ProposalDeps {
  getTask(id: string): ScheduledTask | null;
  listTasks(): ScheduledTask[];
  createTask(input: CreateTaskInput): ScheduledTask;
  updateTask(input: UpdateTaskInput): ScheduledTask;
  deleteTask(id: string): void;
  runNow(id: string): { runId: string };
  setEnabled(id: string, enabled: boolean): ScheduledTask;
  now(): number;
}

export interface ProposalStore {
  propose<K extends ProposalKind>(kind: K, payload: ProposalPayloads[K]): Promise<ProposalTicket>;
  commit(proposeId: string, options: CommitProposalOptions): CommitProposalResult;
}

export function agentTaskSource(sessionId: string): string {
  return `agent:${sessionId}`;
}

interface StoredProposal {
  proposeId: string;
  kind: ProposalKind;
  targetId: string | null;
  payload: ProposalPayloads[ProposalKind];
  payloadHash: string;
  proposedAt: number;
  consumed: boolean;
}

const PERMISSION_MODE_TEXT: Record<BackgroundPermissionMode, string> = {
  auto_deny:
    "auto_deny —— 不授予完整权限，遇到需要授权的操作会自动拒绝。回复我一句确认之后我才会真正落库。",
  full_access:
    "完整权限（full_access）—— 这个任务会在完全没有人工确认的情况下执行工具调用，包括写文件和运行命令。回复我一句确认之后我才会真正落库。",
};

function proposalId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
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

function permissionModeOrNull(raw: unknown): BackgroundPermissionMode | null {
  if (raw === undefined || raw === null) return null;
  if (!isBackgroundPermissionMode(raw)) validation("permissionMode", "permissionMode must be one of: full_access, auto_deny");
  return raw as BackgroundPermissionMode;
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

function normalizeCreate(payload: unknown): CreateTaskInput {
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
    permissionMode: permissionModeOrNull(raw.permissionMode) ?? undefined,
    maxLifetimeMs: optionalInteger(raw.maxLifetimeMs, "maxLifetimeMs"),
    timezone: timezoneOrUndefined(raw.timezone),
    notification: notificationOrNull(raw.notification),
  };
}

function normalizeUpdate(payload: unknown): UpdateTaskInput {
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
  if (raw.permissionMode !== undefined) patch.permissionMode = permissionModeOrNull(raw.permissionMode) ?? undefined;
  if (raw.maxLifetimeMs !== undefined) patch.maxLifetimeMs = optionalInteger(raw.maxLifetimeMs, "maxLifetimeMs");
  if (raw.timezone !== undefined) patch.timezone = timezoneOrUndefined(raw.timezone);
  if (raw.notification !== undefined) patch.notification = notificationOrNull(raw.notification);
  return patch;
}

function asObject(payload: unknown, kind: ProposalKind): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    validation("payload", `${kind} payload must be an object`);
  }
  return payload as Record<string, unknown>;
}

function normalizeSetEnabled(payload: unknown): ProposalPayloads["set_enabled"] {
  const raw = asObject(payload, "set_enabled");
  if (typeof raw.enabled !== "boolean") validation("enabled", "enabled must be a boolean");
  return { id: requiredText(raw.id, "id"), enabled: raw.enabled as boolean };
}

function normalizeId(payload: unknown, kind: ProposalKind): ProposalPayloads["delete"] {
  return { id: requiredText(asObject(payload, kind).id, "id") };
}

function normalizePayload(kind: ProposalKind, payload: unknown): ProposalPayloads[ProposalKind] {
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

function targetIdOf(kind: ProposalKind, payload: ProposalPayloads[ProposalKind]): string | null {
  if (kind === "create") return null;
  return (payload as { id: string }).id;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`;
}

function hashProposal(kind: ProposalKind, payload: ProposalPayloads[ProposalKind]): string {
  return createHash("sha256").update(`${kind}\n${canonical(payload)}`).digest("hex");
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

function fullAccessSuffix(): string {
  return PERMISSION_MODE_TEXT.full_access;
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
  const permissionMode = payload.permissionMode ?? DEFAULT_BACKGROUND_PERMISSION_MODE;
  const defaults = {
    timezone: payload.timezone === undefined,
    model: payload.provider == null && payload.modelId == null,
    thinkingLevel: payload.thinkingLevel == null,
    toolNames: payload.toolNames == null,
    permissionMode: payload.permissionMode === undefined,
    maxLifetimeMs: payload.maxLifetimeMs == null,
    notification: payload.notification == null,
  };
  const lines = [
    "【定时任务提案 · 新建】",
    `名称：${payload.name}`,
    `调度：${cronLine(payload.cron)}`,
    `${factLabel("时区", defaults.timezone)}：${timezone}`,
    `下次运行：${nextRunText}（时间戳 ${nextRunAt ?? "-"}）`,
    `工作目录：${payload.cwd}`,
    `${factLabel("模型", defaults.model)}：${modelLine(payload.provider ?? null, payload.modelId ?? null, payload.thinkingLevel ?? null)}`,
    `${factLabel("工具集", defaults.toolNames)}：${toolNamesText(payload.toolNames ?? null)}`,
    `${factLabel("权限档位", defaults.permissionMode)}：${PERMISSION_MODE_TEXT[permissionMode]}`,
    `${factLabel("超时", defaults.maxLifetimeMs)}：${payload.maxLifetimeMs == null ? "2 小时" : lifetimeText(payload.maxLifetimeMs)}`,
    `${factLabel("通知", defaults.notification)}：${notificationText(payload.notification ?? null)}`,
    `任务内容：${clipForSummary(payload.prompt)}`,
  ];
  if (Object.values(defaults).some(Boolean)) {
    lines.push(`标${DEFAULT_MARK}的项是你没有指定、我按默认值选的；要改哪一项直接说。`);
  }
  lines.push("30 分钟内有效；同一张票据只能提交一次。");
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
  if (payload.provider !== undefined || payload.modelId !== undefined) {
    const provider = payload.provider === undefined ? task.provider : payload.provider;
    const modelId = payload.modelId === undefined ? task.modelId : payload.modelId;
    changed.push(`模型：${modelLine(task.provider, task.modelId, null)} → ${modelTarget(provider, modelId)}`);
  }
  if (payload.thinkingLevel !== undefined) {
    changed.push(
      `推理档位：${task.thinkingLevel ?? "未指定"} → ${payload.thinkingLevel ?? CLEAR_THINKING_LEVEL}`,
    );
  }
  if (payload.toolNames !== undefined) {
    changed.push(`工具集：${toolNamesText(task.toolNames)} → ${toolNamesTarget(payload.toolNames)}`);
  }
  if (payload.permissionMode !== undefined) {
    changed.push(
      payload.permissionMode === "full_access"
        ? `权限档位：${task.permissionMode} → ${fullAccessSuffix()}`
        : `权限档位：${task.permissionMode} → ${PERMISSION_MODE_TEXT.auto_deny}`,
    );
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
    "【定时任务提案 · 修改】",
    `任务：${task.name}（id ${task.id}）`,
    ...changed.map((line) => `变更：${line}`),
    `调度：${cronLine(cron)}`,
    `下次运行：${nextRunText}`,
    "未列出的字段保持原值。30 分钟内有效；同一张票据只能提交一次。",
  ];
  return { summary: lines.join("\n"), cronText: describeCron(cron).text, nextRunAt, nextRunText };
}

function describeSetEnabled(task: ScheduledTask, enabled: boolean, now: number): Described {
  const nextRunAt = enabled ? cronNextRuns(task.cron, 1, task.timezone, new Date(now))[0] ?? null : null;
  const lines = [
    enabled ? "【定时任务提案 · 恢复】" : "【定时任务提案 · 暂停】",
    `任务：${task.name}（id ${task.id}）`,
    enabled
      ? "状态：停用 → 启用。恢复后按原调度自动触发。"
      : "状态：启用 → 停用。停用后不再自动触发，已排好的唤醒会被取消。",
    "30 分钟内有效；同一张票据只能提交一次。",
  ];
  return {
    summary: lines.join("\n"),
    cronText: describeCron(task.cron).text,
    nextRunAt,
    nextRunText: nextRunAt === null ? "已停用，暂无下次运行时间" : formatMoment(nextRunAt, task.timezone, now),
  };
}

function describeExisting(kind: ProposalKind, task: ScheduledTask, now: number): Described {
  const nextRunAt = cronNextRuns(task.cron, 1, task.timezone, new Date(now))[0] ?? null;
  const nextRunText = nextRunAt === null ? "暂无下次运行时间" : formatMoment(nextRunAt, task.timezone, now);
  const header = kind === "delete" ? "【定时任务提案 · 删除】" : "【定时任务提案 · 立即运行】";
  const action =
    kind === "delete" ? "删除后不可恢复。" : "将立刻执行一次：会立刻消耗一次模型调用，且不会改变下次运行时间。";
  const lines = [
    header,
    `任务：${task.name}（id ${task.id}）`,
    `调度：${cronLine(task.cron)}`,
    `下次运行：${nextRunText}`,
    action,
    "30 分钟内有效；同一张票据只能提交一次。",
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

export function createProposalStore(deps: ProposalDeps): ProposalStore {
  const proposals = new Map<string, StoredProposal>();

  async function assertCwdAllowed(cwd: string): Promise<void> {
    const roots = await getAllowedRoots();
    if (isPathAllowed(cwd, roots)) return;
    throw new SchedulerCapabilityError(
      "validation",
      `cwd is outside the allowed workspaces: ${cwd}. Allowed roots: ${[...roots].join(", ") || "(none)"}`,
      "cwd",
    );
  }

  function purge(now: number): void {
    for (const [id, proposal] of proposals) {
      if (now - proposal.proposedAt > PROPOSAL_TTL_MS) proposals.delete(id);
    }
  }

  return {
    async propose(kind, payload) {
      if (!PROPOSAL_KINDS.includes(kind)) {
        throw new SchedulerCapabilityError("validation", `unknown proposal kind: ${String(kind)}`);
      }
      const normalized = normalizePayload(kind, payload);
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
      purge(now);
      const described =
        kind === "create"
          ? describeCreate(normalized as CreateTaskInput, now)
          : kind === "update"
            ? describeUpdate(normalized as UpdateTaskInput, target!, now)
            : kind === "set_enabled"
              ? describeSetEnabled(target!, (normalized as ProposalPayloads["set_enabled"]).enabled, now)
              : describeExisting(kind, target!, now);
      const proposeId = proposalId();
      const stored: StoredProposal = {
        proposeId,
        kind,
        targetId,
        payload: normalized,
        payloadHash: hashProposal(kind, normalized),
        proposedAt: now,
        consumed: false,
      };
      proposals.set(proposeId, stored);
      log.info("proposal created", { proposeId, kind, targetId });

      return {
        proposeId,
        kind,
        targetId,
        proposedAt: now,
        expiresAt: now + PROPOSAL_TTL_MS,
        payload: normalized,
        summary: described.summary,
        cronText: described.cronText,
        nextRunAt: described.nextRunAt,
        nextRunText: described.nextRunText,
      };
    },

    commit(proposeId, options) {
      if (typeof proposeId !== "string" || !proposeId) {
        throw new SchedulerCapabilityError(
          "proposal_missing",
          "no proposal id: call propose_scheduled_task_change first and commit with the returned proposeId",
        );
      }
      const stored = proposals.get(proposeId);
      if (!stored) {
        throw new SchedulerCapabilityError("proposal_not_found", `unknown proposal: ${proposeId}`);
      }
      if (stored.consumed) {
        throw new SchedulerCapabilityError("proposal_consumed", `proposal already committed: ${proposeId}`);
      }
      const now = deps.now();
      if (now - stored.proposedAt > PROPOSAL_TTL_MS) {
        throw new SchedulerCapabilityError(
          "proposal_expired",
          `proposal expired: made ${Math.round((now - stored.proposedAt) / 60000)} minutes ago, ttl is 30 minutes`,
        );
      }
      if (options.payload !== undefined) {
        const provided = normalizePayload(stored.kind, options.payload);
        if (hashProposal(stored.kind, provided) !== stored.payloadHash) {
          throw new SchedulerCapabilityError(
            "proposal_payload_mismatch",
            "payload differs from the proposal: commit exactly what the user was shown",
          );
        }
      }
      const replies = options.userMessageTimestamps
        .filter((at) => typeof at === "number" && Number.isFinite(at) && at > stored.proposedAt)
        .sort((a, b) => a - b);
      if (replies.length === 0) {
        throw new SchedulerCapabilityError(
          "proposal_user_turn_missing",
          "no user message after the proposal: ask the user to confirm, then commit in the next turn",
        );
      }
      if (replies.length > 1) {
        throw new SchedulerCapabilityError(
          "proposal_user_turn_stale",
          "more than one user message arrived after this proposal: what the user agreed to may have moved on, so propose the change again",
        );
      }

      stored.consumed = true;
      const source = agentTaskSource(options.sessionId);
      log.info("proposal committed", { proposeId, kind: stored.kind, targetId: stored.targetId, source });

      switch (stored.kind) {
        case "create": {
          const task = deps.createTask({ ...(stored.payload as CreateTaskInput), source });
          return { kind: stored.kind, task, runId: null, source };
        }
        case "update": {
          const task = deps.updateTask(stored.payload as UpdateTaskInput);
          return { kind: stored.kind, task, runId: null, source };
        }
        case "delete": {
          deps.deleteTask((stored.payload as ProposalPayloads["delete"]).id);
          return { kind: stored.kind, task: null, runId: null, source };
        }
        case "run_now": {
          const { runId } = deps.runNow((stored.payload as ProposalPayloads["run_now"]).id);
          return { kind: stored.kind, task: deps.getTask((stored.payload as ProposalPayloads["run_now"]).id), runId, source };
        }
        case "set_enabled": {
          const payload = stored.payload as ProposalPayloads["set_enabled"];
          const task = deps.setEnabled(payload.id, payload.enabled);
          return { kind: stored.kind, task, runId: null, source };
        }
      }
    },
  };
}
