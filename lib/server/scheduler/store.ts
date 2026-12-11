import { Cron } from "croner";
import { migrateToolName } from "../../shared/subagent";
import { existsSync } from "fs";
import { getSchedulerDb, hasSchedulerStore } from "./db";
import { notifyStatus } from "@/lib/server/status-stream/events";
import { sanitizeNotification } from "@/lib/server/notifications";
import { type SchedulerFinishedRun } from "@/lib/shared/scheduler-unread";
import { createLogger } from "../logger";
import type { TaskNotification } from "@/lib/shared/notifications";
import {
  DEFAULT_SANDBOX_POLICY,
  parseSandboxPolicyInput,
  parseStoredSandboxPolicy,
  SANDBOX_POLICY_FIELD_ERROR,
  type SandboxPolicy,
} from "@/lib/shared/sandbox-policy";

const log = createLogger("scheduler-store");

const MAX_NAME_LENGTH = 200;
const MAX_PROMPT_LENGTH = 50_000;
const MAX_CRON_LENGTH = 100;
const DEFAULT_RUNS_LIMIT = 50;

const MIN_MAX_LIFETIME_MS = 1_000;
const MAX_MAX_LIFETIME_MS = 24 * 60 * 60 * 1000;

export type TaskRunStatus = "running" | "success" | "error" | "timeout" | "interrupted";

export interface ScheduledTask {
  id: string;
  name: string;
  cron: string;
  cwd: string;
  prompt: string;
  enabled: boolean;
  provider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
  toolNames: string[] | null;
  sandboxPolicy: SandboxPolicy;
  maxLifetimeMs: number | null;
  timezone: string;
  notification: TaskNotification | null;
  source: string;
  createdAt: number;
  updatedAt: number;
  lastRunAt: number | null;
  nextRunAt: number | null;
  lastRunStatus: TaskRunStatus | null;
}

export interface TaskRun {
  id: string;
  taskId: string;
  startedAt: number;
  endedAt: number | null;
  status: TaskRunStatus;
  replyText: string | null;
  error: string | null;
  sessionId: string | null;
  durationMs: number | null;
}

export interface CreateTaskInput {
  name: string;
  cron: string;
  cwd: string;
  prompt: string;
  enabled?: boolean;
  provider?: string | null;
  modelId?: string | null;
  thinkingLevel?: string | null;
  toolNames?: string[] | null;
  sandboxPolicy?: SandboxPolicy;
  maxLifetimeMs?: number | null;
  timezone?: string;
  notification?: TaskNotification | null;
  source?: string;
}

export interface UpdateTaskInput {
  id: string;
  name?: string;
  cron?: string;
  cwd?: string;
  prompt?: string;
  enabled?: boolean;
  provider?: string | null;
  modelId?: string | null;
  thinkingLevel?: string | null;
  toolNames?: string[] | null;
  sandboxPolicy?: SandboxPolicy;
  maxLifetimeMs?: number | null;
  timezone?: string;
  notification?: TaskNotification | null;
}

function validateNotification(raw: unknown): TaskNotification | null {
  if (raw === null || raw === undefined) return null;
  try {
    return sanitizeNotification(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new SchedulerValidationError("notification", message);
  }
}

export interface RecordRunEndInput {
  status: TaskRunStatus;
  replyText?: string | null;
  error?: string | null;
  sessionId?: string | null;
  durationMs?: number;
}

export interface RunningTaskRun {
  id: string;
  startedAt: number;
  sessionId: string | null;
}

export class SchedulerValidationError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "SchedulerValidationError";
    this.field = field;
  }
}

export class SchedulerNotFoundError extends Error {
  constructor(id: string) {
    super(`Scheduled task not found: ${id}`);
    this.name = "SchedulerNotFoundError";
  }
}

function validateName(raw: unknown): string {
  if (typeof raw !== "string") throw new SchedulerValidationError("name", "name must be a string");
  const v = raw.trim();
  if (!v) throw new SchedulerValidationError("name", "name is required");
  if (v.length > MAX_NAME_LENGTH) throw new SchedulerValidationError("name", `name must be ≤ ${MAX_NAME_LENGTH} chars`);
  return v;
}

function validateCron(raw: unknown): string {
  if (typeof raw !== "string") throw new SchedulerValidationError("cron", "cron must be a string");
  const v = raw.trim();
  if (!v) throw new SchedulerValidationError("cron", "cron is required");
  if (v.length > MAX_CRON_LENGTH) throw new SchedulerValidationError("cron", `cron must be ≤ ${MAX_CRON_LENGTH} chars`);
  try {
    new Cron(v);
  } catch (err) {
    throw new SchedulerValidationError(
      "cron",
      `invalid cron expression: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return v;
}

function validateCwd(raw: unknown): string {
  if (typeof raw !== "string") throw new SchedulerValidationError("cwd", "cwd must be a string");
  const v = raw.trim();
  if (!v) throw new SchedulerValidationError("cwd", "cwd is required");
  if (!existsSync(v)) throw new SchedulerValidationError("cwd", `cwd does not exist: ${v}`);
  return v;
}

function validatePrompt(raw: unknown): string {
  if (typeof raw !== "string") throw new SchedulerValidationError("prompt", "prompt must be a string");
  const v = raw.trim();
  if (!v) throw new SchedulerValidationError("prompt", "prompt is required");
  if (v.length > MAX_PROMPT_LENGTH)
    throw new SchedulerValidationError("prompt", `prompt must be ≤ ${MAX_PROMPT_LENGTH} chars`);
  return v;
}

function validateOptionalString(field: string, raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") throw new SchedulerValidationError(field, `${field} must be a string`);
  return raw.trim() || null;
}

function validateToolNames(raw: unknown): string[] | null {
  if (raw === null || raw === undefined) return null;
  if (Array.isArray(raw)) {
    if (!raw.every((t) => typeof t === "string")) {
      throw new SchedulerValidationError("toolNames", "toolNames must be an array of strings");
    }
    return raw as string[];
  }
  throw new SchedulerValidationError("toolNames", "toolNames must be an array or null");
}

function validateSandboxPolicy(raw: unknown): SandboxPolicy {
  const policy = parseSandboxPolicyInput(raw);
  if (!policy) {
    throw new SchedulerValidationError("sandboxPolicy", SANDBOX_POLICY_FIELD_ERROR);
  }
  return policy;
}

function validateTimezone(raw: unknown): string {
  if (raw === undefined || raw === null || raw === "") return "UTC";
  if (typeof raw !== "string") throw new SchedulerValidationError("timezone", "timezone must be a string");
  const value = raw.trim();
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    throw new SchedulerValidationError("timezone", "timezone must be a valid IANA timezone");
  }
}

function validateMaxLifetimeMs(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    throw new SchedulerValidationError("maxLifetimeMs", "maxLifetimeMs must be a number");
  }
  if (!Number.isInteger(raw)) {
    throw new SchedulerValidationError("maxLifetimeMs", "maxLifetimeMs must be an integer");
  }
  if (raw < MIN_MAX_LIFETIME_MS) {
    throw new SchedulerValidationError("maxLifetimeMs", `maxLifetimeMs must be ≥ ${MIN_MAX_LIFETIME_MS} (1 second)`);
  }
  if (raw > MAX_MAX_LIFETIME_MS) {
    throw new SchedulerValidationError("maxLifetimeMs", `maxLifetimeMs must be ≤ ${MAX_MAX_LIFETIME_MS} (24 hours)`);
  }
  return raw;
}

export interface ExecutionConfigValues {
  provider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
  toolNames: string[] | null;
  sandboxPolicy: SandboxPolicy | null;
}

export function validateExecutionConfig(raw: unknown): ExecutionConfigValues {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SchedulerValidationError("executionConfig", "executionConfig must be an object");
  }
  const { model, toolNames, sandboxPolicy, permissionMode, thinkingLevel } = raw as {
    model?: unknown;
    toolNames?: unknown;
    sandboxPolicy?: unknown;
    permissionMode?: unknown;
    thinkingLevel?: unknown;
  };
  let provider: string | null = null;
  let modelId: string | null = null;
  if (model !== undefined && model !== null) {
    if (typeof model !== "object" || Array.isArray(model)) {
      throw new SchedulerValidationError("model", "model must be an object");
    }
    const { provider: rawProvider, modelId: rawModelId } = model as {
      provider?: unknown;
      modelId?: unknown;
    };
    provider = validateOptionalString("model.provider", rawProvider);
    modelId = validateOptionalString("model.modelId", rawModelId);
    if ((provider === null) !== (modelId === null)) {
      throw new SchedulerValidationError("model", "model requires both provider and modelId");
    }
  }
  return {
    provider,
    modelId,
    thinkingLevel: validateOptionalString("thinkingLevel", thinkingLevel),
    toolNames: validateToolNames(toolNames),
    sandboxPolicy:
      (sandboxPolicy ?? permissionMode) === undefined || (sandboxPolicy ?? permissionMode) === null
        ? null
        : validateSandboxPolicy(sandboxPolicy ?? permissionMode),
  };
}

function computeNextRun(cron: string, enabled: boolean, timezone: string): number | null {
  if (!enabled) return null;
  try {
    const next = new Cron(cron, { timezone }).nextRun();
    return next ? next.getTime() : null;
  } catch {
    return null;
  }
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

interface Row {
  id: string;
  name: string;
  cron: string;
  cwd: string;
  prompt: string;
  enabled: number;
  provider: string | null;
  model_id: string | null;
  thinking_level: string | null;
  tool_names: string | null;
  sandbox_policy: string | null;
  permission_mode: string | null;
  max_lifetime_ms: number | null;
  timezone: string | null;
  notification: string | null;
  source: string | null;
  created_at: number;
  updated_at: number;
  last_run_at: number | null;
  next_run_at: number | null;
  last_run_status: TaskRunStatus | null;
}

function parseToolNames(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((name): name is string => typeof name === "string").map(migrateToolName);
  } catch {
    return null;
  }
}

function parseNotification(raw: string | null): TaskNotification | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as TaskNotification;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function rowToTask(row: Row): ScheduledTask {
  const enabled = row.enabled === 1;
  const timezone = row.timezone ?? "UTC";
  let nextRunAt = row.next_run_at;
  if (enabled && nextRunAt !== null && nextRunAt < Date.now()) {
    nextRunAt = computeNextRun(row.cron, true, timezone);
  }
  return {
    id: row.id,
    name: row.name,
    cron: row.cron,
    cwd: row.cwd,
    prompt: row.prompt,
    enabled,
    provider: row.provider,
    modelId: row.model_id,
    thinkingLevel: row.thinking_level,
    toolNames: parseToolNames(row.tool_names),
    sandboxPolicy: parseStoredSandboxPolicy(row.sandbox_policy ?? row.permission_mode),
    maxLifetimeMs: row.max_lifetime_ms,
    timezone,
    notification: parseNotification(row.notification),
    source: row.source ?? "ui",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastRunAt: row.last_run_at,
    nextRunAt,
    lastRunStatus: row.last_run_status,
  };
}

const TASK_WITH_LAST_RUN_QUERY = `
  SELECT t.*, (
    SELECT status FROM task_runs r
    WHERE r.task_id = t.id
    ORDER BY r.started_at DESC LIMIT 1
  ) AS last_run_status
  FROM scheduled_tasks t
`;

export function adoptLegacyTaskTimezone(timezoneRaw: string | null): boolean {
  if (!timezoneRaw) return false;
  let timezone: string;
  try {
    timezone = validateTimezone(timezoneRaw);
  } catch {
    return false;
  }
  const db = getSchedulerDb();
  const legacy = db.prepare("SELECT id, cron, enabled FROM scheduled_tasks WHERE timezone IS NULL").all() as Array<{
    id: string;
    cron: string;
    enabled: number;
  }>;
  if (legacy.length === 0) return false;
  const update = db.prepare("UPDATE scheduled_tasks SET timezone = ?, next_run_at = ? WHERE id = ?");
  const repair = db.transaction(() => {
    for (const task of legacy) {
      update.run(timezone, computeNextRun(task.cron, task.enabled === 1, timezone), task.id);
    }
  });
  repair();
  log.info("adopted browser timezone for legacy scheduled tasks", { count: legacy.length, timezone });
  return true;
}

export function listTasks(): ScheduledTask[] {
  const db = getSchedulerDb();
  const rows = db.prepare(`${TASK_WITH_LAST_RUN_QUERY} ORDER BY t.created_at DESC`).all() as Row[];
  return rows.map(rowToTask);
}

export function getTask(id: string): ScheduledTask | null {
  const db = getSchedulerDb();
  const row = db.prepare(`${TASK_WITH_LAST_RUN_QUERY} WHERE t.id = ?`).get(id) as Row | undefined;
  return row ? rowToTask(row) : null;
}

export function createTask(input: CreateTaskInput): ScheduledTask {
  const name = validateName(input.name);
  const cron = validateCron(input.cron);
  const cwd = validateCwd(input.cwd);
  const prompt = validatePrompt(input.prompt);
  const enabled = input.enabled === undefined ? true : !!input.enabled;
  const provider = validateOptionalString("provider", input.provider);
  const modelId = validateOptionalString("modelId", input.modelId);
  const thinkingLevel = validateOptionalString("thinkingLevel", input.thinkingLevel);
  const toolNames = validateToolNames(input.toolNames);
  const sandboxPolicy =
    input.sandboxPolicy === undefined ? { ...DEFAULT_SANDBOX_POLICY } : validateSandboxPolicy(input.sandboxPolicy);
  const maxLifetimeMs = validateMaxLifetimeMs(input.maxLifetimeMs);
  const timezone = validateTimezone(input.timezone);
  const notification = validateNotification(input.notification);
  const now = Date.now();
  const id = newId();
  const nextRunAt = computeNextRun(cron, enabled, timezone);

  getSchedulerDb()
    .prepare(
      `INSERT INTO scheduled_tasks
        (id, name, cron, cwd, prompt, enabled, provider, model_id, thinking_level, tool_names,
         sandbox_policy, max_lifetime_ms, timezone, notification, source, created_at, updated_at, last_run_at, next_run_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .run(
      id,
      name,
      cron,
      cwd,
      prompt,
      enabled ? 1 : 0,
      provider,
      modelId,
      thinkingLevel,
      toolNames ? JSON.stringify(toolNames) : null,
      JSON.stringify(sandboxPolicy),
      maxLifetimeMs,
      timezone,
      notification ? JSON.stringify(notification) : null,
      input.source ?? "ui",
      now,
      now,
      nextRunAt,
    );

  log.info("task created", { id, name, cron, cwd });
  return getTask(id)!;
}

export function updateTask(input: UpdateTaskInput): ScheduledTask {
  const existing = getTask(input.id);
  if (!existing) throw new SchedulerNotFoundError(input.id);

  const patch: Partial<ScheduledTask> = {};
  if (input.name !== undefined) patch.name = validateName(input.name);
  if (input.cron !== undefined) patch.cron = validateCron(input.cron);
  if (input.cwd !== undefined) patch.cwd = validateCwd(input.cwd);
  if (input.prompt !== undefined) patch.prompt = validatePrompt(input.prompt);
  if (input.enabled !== undefined) patch.enabled = !!input.enabled;
  if (input.provider !== undefined) patch.provider = validateOptionalString("provider", input.provider);
  if (input.modelId !== undefined) patch.modelId = validateOptionalString("modelId", input.modelId);
  if (input.thinkingLevel !== undefined)
    patch.thinkingLevel = validateOptionalString("thinkingLevel", input.thinkingLevel);
  if (input.toolNames !== undefined) patch.toolNames = validateToolNames(input.toolNames);
  if (input.sandboxPolicy !== undefined) patch.sandboxPolicy = validateSandboxPolicy(input.sandboxPolicy);
  if (input.maxLifetimeMs !== undefined) patch.maxLifetimeMs = validateMaxLifetimeMs(input.maxLifetimeMs);
  if (input.timezone !== undefined) patch.timezone = validateTimezone(input.timezone);
  if (input.notification !== undefined) patch.notification = validateNotification(input.notification);

  const merged: ScheduledTask = { ...existing, ...patch };
  const nextRunAt = computeNextRun(merged.cron, merged.enabled, merged.timezone);

  getSchedulerDb()
    .prepare(
      `UPDATE scheduled_tasks SET
        name = ?, cron = ?, cwd = ?, prompt = ?, enabled = ?,
        provider = ?, model_id = ?, thinking_level = ?, tool_names = ?,
        sandbox_policy = ?, max_lifetime_ms = ?, timezone = ?, notification = ?,
        updated_at = ?, next_run_at = ?
       WHERE id = ?`,
    )
    .run(
      merged.name,
      merged.cron,
      merged.cwd,
      merged.prompt,
      merged.enabled ? 1 : 0,
      merged.provider,
      merged.modelId,
      merged.thinkingLevel,
      merged.toolNames ? JSON.stringify(merged.toolNames) : null,
      JSON.stringify(merged.sandboxPolicy),
      merged.maxLifetimeMs,
      merged.timezone,
      merged.notification ? JSON.stringify(merged.notification) : null,
      Date.now(),
      nextRunAt,
      input.id,
    );

  log.info("task updated", { id: input.id });
  return getTask(input.id)!;
}

export function deleteTask(id: string): void {
  const db = getSchedulerDb();
  const res = db.prepare("DELETE FROM scheduled_tasks WHERE id = ?").run(id);
  if (res.changes === 0) throw new SchedulerNotFoundError(id);
  log.info("task deleted", { id });
}

export function listRunningRuns(): RunningTaskRun[] {
  const rows = getSchedulerDb()
    .prepare("SELECT id, started_at, session_id FROM task_runs WHERE status = 'running'")
    .all() as Array<{ id: string; started_at: number; session_id: string | null }>;
  return rows.map((row) => ({
    id: row.id,
    startedAt: row.started_at,
    sessionId: row.session_id,
  }));
}

export function listRecentFinishedRuns(limit: number): SchedulerFinishedRun[] {
  if (!hasSchedulerStore()) return [];
  const rows = getSchedulerDb()
    .prepare(
      `SELECT status, ended_at
         FROM task_runs
        WHERE ended_at IS NOT NULL AND status != 'running'
        ORDER BY ended_at DESC
        LIMIT ?`,
    )
    .all(Math.max(1, Math.floor(limit))) as Array<{ status: TaskRunStatus; ended_at: number }>;
  return rows.map((row) => ({ status: row.status, endedAt: row.ended_at }));
}

export function countRunningRuns(): number {
  if (!hasSchedulerStore()) return 0;
  const row = getSchedulerDb().prepare("SELECT COUNT(*) AS count FROM task_runs WHERE status = 'running'").get() as {
    count: number;
  };
  return row.count;
}

export function listRuns(taskId: string, limit: number = DEFAULT_RUNS_LIMIT): TaskRun[] {
  const db = getSchedulerDb();
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT id, task_id, started_at, ended_at, status, reply_text, error, session_id, duration_ms
         FROM task_runs
        WHERE task_id = ?
        ORDER BY started_at DESC
        LIMIT ?`,
    )
    .all(taskId, safeLimit) as Array<{
    id: string;
    task_id: string;
    started_at: number;
    ended_at: number | null;
    status: TaskRunStatus;
    reply_text: string | null;
    error: string | null;
    session_id: string | null;
    duration_ms: number | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    taskId: r.task_id,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    status: r.status,
    replyText: r.reply_text,
    error: r.error,
    sessionId: r.session_id,
    durationMs: r.duration_ms,
  }));
}

export function getRun(runId: string): TaskRun | null {
  const db = getSchedulerDb();
  const row = db
    .prepare(
      `SELECT id, task_id, started_at, ended_at, status, reply_text, error, session_id, duration_ms
         FROM task_runs WHERE id = ?`,
    )
    .get(runId) as
    | {
        id: string;
        task_id: string;
        started_at: number;
        ended_at: number | null;
        status: TaskRunStatus;
        reply_text: string | null;
        error: string | null;
        session_id: string | null;
        duration_ms: number | null;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    taskId: row.task_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    status: row.status,
    replyText: row.reply_text,
    error: row.error,
    sessionId: row.session_id,
    durationMs: row.duration_ms,
  };
}

export function recordRunStart(taskId: string): TaskRun {
  const id = newId();
  const startedAt = Date.now();
  const task = getSchedulerDb()
    .prepare("SELECT sandbox_policy, permission_mode FROM scheduled_tasks WHERE id = ?")
    .get(taskId) as { sandbox_policy: string | null; permission_mode: string | null } | undefined;
  const policy = parseStoredSandboxPolicy(task?.sandbox_policy ?? task?.permission_mode);
  getSchedulerDb()
    .prepare(
      `INSERT INTO task_runs (id, task_id, started_at, status, sandbox_policy)
       VALUES (?, ?, ?, 'running', ?)`,
    )
    .run(id, taskId, startedAt, JSON.stringify(policy));
  notifyStatus("global");
  return {
    id,
    taskId,
    startedAt,
    endedAt: null,
    status: "running",
    replyText: null,
    error: null,
    sessionId: null,
    durationMs: null,
  };
}

export function recordRunEnd(runId: string, input: RecordRunEndInput): TaskRun {
  const now = Date.now();
  const existing = getRun(runId);
  if (!existing) throw new SchedulerNotFoundError(runId);
  const durationMs = input.durationMs ?? now - existing.startedAt;
  getSchedulerDb()
    .prepare(
      `UPDATE task_runs SET
        ended_at = ?, status = ?, reply_text = ?, error = ?, session_id = ?, duration_ms = ?
       WHERE id = ?`,
    )
    .run(now, input.status, input.replyText ?? null, input.error ?? null, input.sessionId ?? null, durationMs, runId);

  getSchedulerDb().prepare("UPDATE scheduled_tasks SET last_run_at = ? WHERE id = ?").run(now, existing.taskId);

  notifyStatus("global");
  return getRun(runId)!;
}

export function listRunSessionSandboxPolicies(): Record<string, SandboxPolicy> {
  if (!hasSchedulerStore()) return {};
  const rows = getSchedulerDb()
    .prepare(
      `SELECT session_id, sandbox_policy, permission_mode
         FROM task_runs
        WHERE session_id IS NOT NULL
        ORDER BY started_at ASC`,
    )
    .all() as Array<{
    session_id: string;
    sandbox_policy: string | null;
    permission_mode: string | null;
  }>;
  const policies: Record<string, SandboxPolicy> = {};
  for (const row of rows) {
    policies[row.session_id] = parseStoredSandboxPolicy(row.sandbox_policy ?? row.permission_mode);
  }
  return policies;
}

export function getRunSessionSandboxPolicy(sessionId: string): SandboxPolicy | null {
  if (!hasSchedulerStore()) return null;
  const row = getSchedulerDb()
    .prepare(
      `SELECT sandbox_policy, permission_mode
         FROM task_runs
        WHERE session_id = ?
        ORDER BY started_at DESC LIMIT 1`,
    )
    .get(sessionId) as { sandbox_policy: string | null; permission_mode: string | null } | undefined;
  return row ? parseStoredSandboxPolicy(row.sandbox_policy ?? row.permission_mode) : null;
}
