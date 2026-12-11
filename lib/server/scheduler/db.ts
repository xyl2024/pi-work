import Database from "better-sqlite3";
import { dirname } from "path";
import { existsSync, mkdirSync } from "fs";
import { createLogger } from "../logger";
import { dataPath } from "../data-dir";
import { ownsSchemaMigrations } from "../schema-ownership";

const log = createLogger("scheduler-db");

declare global {
  var __piSchedulerDb: Database.Database | undefined;
  var __piSchedulerMigrated: boolean | undefined;
}

function resolveDbPath(): string {
  const override = process.env.PI_WORK_SCHEDULER_DB?.trim();
  if (override) return override;
  return dataPath("scheduler.db");
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS scheduled_tasks (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    cron            TEXT NOT NULL,
    cwd             TEXT NOT NULL,
    prompt          TEXT NOT NULL,
    enabled         INTEGER NOT NULL DEFAULT 1,
    provider        TEXT,
    model_id        TEXT,
    thinking_level  TEXT,
    tool_names      TEXT,
    sandbox_policy  TEXT,
    permission_mode TEXT,
    max_lifetime_ms INTEGER,
    timezone        TEXT,
    notification    TEXT,
    source          TEXT,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL,
    last_run_at     INTEGER,
    next_run_at     INTEGER
  );

  CREATE TABLE IF NOT EXISTS task_runs (
    id          TEXT PRIMARY KEY,
    task_id     TEXT NOT NULL,
    started_at  INTEGER NOT NULL,
    ended_at    INTEGER,
    status      TEXT NOT NULL,
    reply_text  TEXT,
    error       TEXT,
    session_id  TEXT,
    duration_ms INTEGER,
    sandbox_policy TEXT,
    permission_mode TEXT,
    FOREIGN KEY (task_id) REFERENCES scheduled_tasks(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_task_runs_task_started
    ON task_runs(task_id, started_at DESC);
  CREATE INDEX IF NOT EXISTS idx_scheduled_tasks_enabled_next
    ON scheduled_tasks(enabled, next_run_at);
`;

function runMigrations(db: Database.Database): void {
  const taskColumns = db.prepare("PRAGMA table_info(scheduled_tasks)").all() as Array<{ name: string }>;
  const hasMaxLifetime = taskColumns.some((c) => c.name === "max_lifetime_ms");
  if (!hasMaxLifetime) {
    db.exec("ALTER TABLE scheduled_tasks ADD COLUMN max_lifetime_ms INTEGER");
    log.info("migration: added scheduled_tasks.max_lifetime_ms column");
  }
  const hasTimezone = taskColumns.some((c) => c.name === "timezone");
  if (!hasTimezone) {
    db.exec("ALTER TABLE scheduled_tasks ADD COLUMN timezone TEXT");
    log.info("migration: added scheduled_tasks.timezone column");
  }
  const hasNotification = taskColumns.some((c) => c.name === "notification");
  if (!hasNotification) {
    db.exec("ALTER TABLE scheduled_tasks ADD COLUMN notification TEXT");
    log.info("migration: added scheduled_tasks.notification column");
  }
  const hasSandboxPolicy = taskColumns.some((c) => c.name === "sandbox_policy");
  if (!hasSandboxPolicy) {
    db.exec("ALTER TABLE scheduled_tasks ADD COLUMN sandbox_policy TEXT");
    log.info("migration: added scheduled_tasks.sandbox_policy column");
  }
  const hasPermissionMode = taskColumns.some((c) => c.name === "permission_mode");
  if (!hasPermissionMode) {
    db.exec("ALTER TABLE scheduled_tasks ADD COLUMN permission_mode TEXT");
    log.info("migration: added scheduled_tasks.permission_mode column");
  }
  const hasSource = taskColumns.some((c) => c.name === "source");
  if (!hasSource) {
    db.exec("ALTER TABLE scheduled_tasks ADD COLUMN source TEXT");
    log.info("migration: added scheduled_tasks.source column");
  }
  const runColumns = db.prepare("PRAGMA table_info(task_runs)").all() as Array<{ name: string }>;
  const hasRunSandboxPolicy = runColumns.some((c) => c.name === "sandbox_policy");
  if (!hasRunSandboxPolicy) {
    db.exec("ALTER TABLE task_runs ADD COLUMN sandbox_policy TEXT");
    log.info("migration: added task_runs.sandbox_policy column");
  }
  const hasRunPermissionMode = runColumns.some((c) => c.name === "permission_mode");
  if (!hasRunPermissionMode) {
    db.exec("ALTER TABLE task_runs ADD COLUMN permission_mode TEXT");
    log.info("migration: added task_runs.permission_mode column");
  }
}

export function hasSchedulerStore(): boolean {
  return existsSync(resolveDbPath());
}

export function getSchedulerDb(): Database.Database {
  if (globalThis.__piSchedulerDb) return globalThis.__piSchedulerDb;

  const dbPath = resolveDbPath();
  mkdirSync(dirname(dbPath), { recursive: true });

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  if (ownsSchemaMigrations()) {
    db.exec(SCHEMA);

    if (!globalThis.__piSchedulerMigrated) {
      globalThis.__piSchedulerMigrated = true;
      runMigrations(db);
    }
  }

  globalThis.__piSchedulerDb = db;
  return db;
}
