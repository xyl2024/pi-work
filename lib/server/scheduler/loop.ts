import { Cron } from "croner";
import { migrateToolName } from "../../shared/subagent";
import { getSchedulerDb } from "./db";
import { recordRunStart, type ScheduledTask } from "./store";
import { runTask } from "./runner";
import type { TaskNotification } from "@/lib/shared/notifications";
import { parseStoredSandboxPolicy } from "@/lib/shared/sandbox-policy";
import { createLogger } from "../logger";

const log = createLogger("scheduler/loop");

let timer: ReturnType<typeof setTimeout> | null = null;

export function ensureLoop(): void {
  if (timer !== null) return;
  log.info("scheduler loop starting");
  reconcileStaleTasks(Date.now());
  scheduleNext(0);
}

function reconcileStaleTasks(now: number): void {
  const rows = getSchedulerDb()
    .prepare(
      `SELECT id, cron, timezone FROM scheduled_tasks
        WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at < ?`,
    )
    .all(now) as Array<{ id: string; cron: string; timezone: string | null }>;
  if (rows.length === 0) return;
  log.info("skipping missed triggers — advancing to next future run", {
    count: rows.length,
  });
  for (const row of rows) {
    advanceNextRun(row.id, row.cron, row.timezone ?? "UTC");
  }
}

export function reschedule(): void {
  if (timer === null) {
    ensureLoop();
    return;
  }
  clearTimeout(timer);
  timer = null;
  scheduleNext(0);
}

interface TaskRow {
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

function rowToTask(row: TaskRow): ScheduledTask {
  let toolNames: string[] | null = null;
  if (row.tool_names) {
    try {
      const parsed = JSON.parse(row.tool_names);
      if (Array.isArray(parsed)) {
        toolNames = parsed
          .filter((name): name is string => typeof name === "string")
          .map(migrateToolName);
      }
    } catch {
    }
  }
  return {
    id: row.id,
    name: row.name,
    cron: row.cron,
    cwd: row.cwd,
    prompt: row.prompt,
    enabled: row.enabled === 1,
    provider: row.provider,
    modelId: row.model_id,
    thinkingLevel: row.thinking_level,
    toolNames,
    sandboxPolicy: parseStoredSandboxPolicy(row.sandbox_policy ?? row.permission_mode),
    maxLifetimeMs: row.max_lifetime_ms,
    timezone: row.timezone ?? "UTC",
    notification: parseNotification(row.notification),
    source: row.source ?? "ui",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastRunAt: row.last_run_at,
    nextRunAt: row.next_run_at,
    lastRunStatus: null,
  };
}

function loadDueTasks(now: number): ScheduledTask[] {
  const rows = getSchedulerDb()
    .prepare(
      `SELECT id, name, cron, cwd, prompt, enabled, provider, model_id,
              thinking_level, tool_names, sandbox_policy, permission_mode, max_lifetime_ms, timezone, notification, source, created_at, updated_at,
              last_run_at, next_run_at
         FROM scheduled_tasks
        WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
        ORDER BY next_run_at ASC`,
    )
    .all(now) as TaskRow[];
  return rows.map(rowToTask);
}

function loadNextWake(): number | null {
  const row = getSchedulerDb()
    .prepare(
      `SELECT MIN(next_run_at) AS next FROM scheduled_tasks
        WHERE enabled = 1 AND next_run_at IS NOT NULL`,
    )
    .get() as { next: number | null };
  return row.next;
}

function advanceNextRun(taskId: string, cron: string, timezone: string): void {
  try {
    const next = new Cron(cron, { timezone }).nextRun();
    getSchedulerDb()
      .prepare("UPDATE scheduled_tasks SET next_run_at = ? WHERE id = ?")
      .run(next ? next.getTime() : null, taskId);
  } catch (err) {
    log.warn("failed to advance next_run_at", { taskId, cron, timezone, error: String(err) });
  }
}

function scheduleNext(delayMs: number): void {
  if (timer !== null) return;
  const ms = Math.max(0, Math.floor(delayMs));
  timer = setTimeout(tick, ms);
  if (typeof timer.unref === "function") timer.unref();
}

async function tick(): Promise<void> {
  timer = null;
  const now = Date.now();
  const due = loadDueTasks(now);
  if (due.length > 0) {
    log.info("firing scheduled tasks", { count: due.length });
    for (const task of due) {
      const run = recordRunStart(task.id);
      advanceNextRun(task.id, task.cron, task.timezone);
      void runTask(task, run.id);
    }
  }
  const nextWake = loadNextWake();
  if (nextWake === null) {
    log.debug("no enabled tasks; loop idle");
    return;
  }
  const delay = Math.max(0, nextWake - Date.now());
  scheduleNext(delay);
}