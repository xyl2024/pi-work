import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let dir: string;
let counter = 0;

const LEGACY_SCHEMA = `
  CREATE TABLE scheduled_tasks (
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
    max_lifetime_ms INTEGER,
    timezone        TEXT,
    notification    TEXT,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL,
    last_run_at     INTEGER,
    next_run_at     INTEGER
  );
  CREATE TABLE task_runs (
    id          TEXT PRIMARY KEY,
    task_id     TEXT NOT NULL,
    started_at  INTEGER NOT NULL,
    ended_at    INTEGER,
    status      TEXT NOT NULL,
    reply_text  TEXT,
    error       TEXT,
    session_id  TEXT,
    duration_ms INTEGER,
    FOREIGN KEY (task_id) REFERENCES scheduled_tasks(id) ON DELETE CASCADE
  );
  CREATE INDEX idx_task_runs_task_started ON task_runs(task_id, started_at DESC);
  CREATE INDEX idx_scheduled_tasks_enabled_next ON scheduled_tasks(enabled, next_run_at);
`;

function resetSchedulerGlobals(): void {
  const g = globalThis as {
    __piSchedulerDb?: { close: () => void };
    __piSchedulerMigrated?: boolean;
  };
  g.__piSchedulerDb?.close();
  delete g.__piSchedulerDb;
  delete g.__piSchedulerMigrated;
}

function useDatabase(name: string): string {
  resetSchedulerGlobals();
  const path = join(dir, `${name}.db`);
  process.env.PI_WORK_SCHEDULER_DB = path;
  return path;
}

function legacyDatabase(name: string): string {
  resetSchedulerGlobals();
  const path = join(dir, `${name}.db`);
  const db = new Database(path);
  db.exec(LEGACY_SCHEMA);
  db.prepare(
    `INSERT INTO scheduled_tasks
       (id, name, cron, cwd, prompt, enabled, created_at, updated_at)
     VALUES ('legacy-1', 'Nightly', '0 9 * * *', ?, 'hello', 1, 1, 1)`,
  ).run(dir);
  db.close();
  process.env.PI_WORK_SCHEDULER_DB = path;
  return path;
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-scheduler-permission-"));
  process.env.PI_WORK_LOG_FILE = "off";
});

beforeEach(() => {
  useDatabase(`db-${++counter}`);
});

afterAll(() => {
  resetSchedulerGlobals();
  delete process.env.PI_WORK_SCHEDULER_DB;
  delete process.env.PI_WORK_LOG_FILE;
  rmSync(dir, { recursive: true, force: true });
});

function minimalTask(sandboxPolicy?: unknown) {
  return {
    name: "Nightly",
    cron: "0 9 * * *",
    cwd: dir,
    prompt: "do the thing",
    ...(sandboxPolicy === undefined ? {} : { sandboxPolicy: sandboxPolicy as never }),
  };
}

const DEFAULT_POLICY = { mode: "workspace-write", approval: "ask" };
const FULL_ACCESS_POLICY = { mode: "full-access", approval: "never" };

describe("scheduled task sandbox policy storage", () => {
  it("defaults a new task to writing this project while asking", async () => {
    const { createTask } = await import("@/lib/server/scheduler/store");
    const task = createTask(minimalTask());
    expect(task.sandboxPolicy).toEqual(DEFAULT_POLICY);
  });

  it("round-trips a sandbox mode together with an approval policy", async () => {
    const { createTask, getTask, updateTask } = await import("@/lib/server/scheduler/store");

    const full = createTask(minimalTask(FULL_ACCESS_POLICY));
    expect(full.sandboxPolicy).toEqual(FULL_ACCESS_POLICY);
    expect(getTask(full.id)?.sandboxPolicy).toEqual(FULL_ACCESS_POLICY);

    const readOnly = createTask(minimalTask({ mode: "read-only", approval: "ask" }));
    expect(readOnly.sandboxPolicy).toEqual({ mode: "read-only", approval: "ask" });

    const updated = updateTask({ id: readOnly.id, sandboxPolicy: { mode: "workspace-write", approval: "never" } });
    expect(updated.sandboxPolicy).toEqual({ mode: "workspace-write", approval: "never" });
    expect(getTask(readOnly.id)?.sandboxPolicy).toEqual({ mode: "workspace-write", approval: "never" });
  });

  it("rejects unknown shapes instead of defaulting to full access", async () => {
    const { createTask, updateTask, SchedulerValidationError } = await import(
      "@/lib/server/scheduler/store"
    );

    for (const bad of ["yolo", "", null, 1, { mode: "yolo", approval: "ask" }, { mode: "read-only" }]) {
      expect(() => createTask(minimalTask(bad))).toThrow(SchedulerValidationError);
    }

    const task = createTask(minimalTask());
    for (const bad of ["yolo", "", null]) {
      expect(() => updateTask({ id: task.id, sandboxPolicy: bad as never })).toThrow(
        SchedulerValidationError,
      );
    }
  });

  it("reads a legacy permission_mode value as the policy it stood for", async () => {
    const { getSchedulerDb } = await import("@/lib/server/scheduler/db");
    const { createTask, getTask } = await import("@/lib/server/scheduler/store");
    const db = getSchedulerDb();

    const auto = createTask(minimalTask());
    db.prepare("UPDATE scheduled_tasks SET sandbox_policy = NULL, permission_mode = 'auto_deny' WHERE id = ?").run(auto.id);
    expect(getTask(auto.id)?.sandboxPolicy).toEqual(DEFAULT_POLICY);

    const full = createTask(minimalTask());
    db.prepare("UPDATE scheduled_tasks SET sandbox_policy = NULL, permission_mode = 'full_access' WHERE id = ?").run(full.id);
    expect(getTask(full.id)?.sandboxPolicy).toEqual(FULL_ACCESS_POLICY);
  });

  it("reads a row that predates both columns as the default policy", async () => {
    legacyDatabase("legacy-scheduler");
    const { getTask, listTasks } = await import("@/lib/server/scheduler/store");

    expect(getTask("legacy-1")?.sandboxPolicy).toEqual(DEFAULT_POLICY);
    expect(listTasks().map((task) => task.sandboxPolicy)).toEqual([DEFAULT_POLICY]);
  });

  it("treats a NULL or unrecognised stored policy as the default policy", async () => {
    const { getSchedulerDb } = await import("@/lib/server/scheduler/db");
    const { createTask, getTask } = await import("@/lib/server/scheduler/store");

    const task = createTask(minimalTask(FULL_ACCESS_POLICY));
    const db = getSchedulerDb();
    db.prepare("UPDATE scheduled_tasks SET sandbox_policy = NULL WHERE id = ?").run(task.id);
    expect(getTask(task.id)?.sandboxPolicy).toEqual(DEFAULT_POLICY);

    db.prepare("UPDATE scheduled_tasks SET sandbox_policy = 'yolo' WHERE id = ?").run(task.id);
    expect(getTask(task.id)?.sandboxPolicy).toEqual(DEFAULT_POLICY);
  });

  it("records the task's policy on the run when it starts", async () => {
    const { createTask, recordRunStart } = await import("@/lib/server/scheduler/store");
    const { getSchedulerDb } = await import("@/lib/server/scheduler/db");

    const full = createTask(minimalTask(FULL_ACCESS_POLICY));
    const readOnly = createTask(minimalTask({ mode: "read-only", approval: "ask" }));
    const fullRun = recordRunStart(full.id);
    const readOnlyRun = recordRunStart(readOnly.id);
    const rows = getSchedulerDb()
      .prepare("SELECT id, sandbox_policy FROM task_runs")
      .all() as Array<{ id: string; sandbox_policy: string | null }>;

    expect(JSON.parse(rows.find((row) => row.id === fullRun.id)?.sandbox_policy ?? "null")).toEqual(
      FULL_ACCESS_POLICY,
    );
    expect(
      JSON.parse(rows.find((row) => row.id === readOnlyRun.id)?.sandbox_policy ?? "null"),
    ).toEqual({ mode: "read-only", approval: "ask" });
  });

  it("adds the sandbox_policy columns to an old database idempotently", async () => {
    legacyDatabase("legacy-idempotent");
    const { getSchedulerDb } = await import("@/lib/server/scheduler/db");

    getSchedulerDb();
    resetSchedulerGlobals();
    const db = getSchedulerDb();
    const taskColumns = db.prepare("PRAGMA table_info(scheduled_tasks)").all() as Array<{ name: string }>;
    const runColumns = db.prepare("PRAGMA table_info(task_runs)").all() as Array<{ name: string }>;
    expect(taskColumns.filter((column) => column.name === "sandbox_policy")).toHaveLength(1);
    expect(runColumns.filter((column) => column.name === "sandbox_policy")).toHaveLength(1);
  });
});
