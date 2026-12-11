import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  MemoryDreamRun,
  MemoryDreamRunPatch,
  MemoryDreamRunStatus,
  MemoryDreamStore,
} from "@/lib/shared/memory-dream";
import { dataPath } from "./data-dir";
import { createLogger } from "./logger";
import { ownsSchemaMigrations } from "./schema-ownership";

const log = createLogger("memory/dream-store");

declare global {
  var __piMemoryDreamDb: Database.Database | undefined;
}

function resolveDbPath(): string {
  const override = process.env.PI_WORK_MEMORY_DREAM_DB?.trim();
  if (override) return override;
  return dataPath("memory-dreams.db");
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS memory_dream_runs (
    id          TEXT PRIMARY KEY,
    started_at  INTEGER NOT NULL,
    ended_at    INTEGER,
    status      TEXT NOT NULL,
    session_id  TEXT,
    record_path TEXT,
    error       TEXT,
    duration_ms INTEGER,
    tokens      INTEGER,
    touched     INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_memory_dream_runs_started
    ON memory_dream_runs(started_at DESC);
`;

interface DreamRow {
  id: string;
  started_at: number;
  ended_at: number | null;
  status: string;
  session_id: string | null;
  record_path: string | null;
  error: string | null;
  duration_ms: number | null;
  tokens: number | null;
  touched: number | null;
}

function toRun(row: DreamRow): MemoryDreamRun {
  return {
    id: row.id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    status: row.status as MemoryDreamRunStatus,
    sessionId: row.session_id,
    recordPath: row.record_path,
    error: row.error,
    durationMs: row.duration_ms,
    tokens: row.tokens,
    touched: row.touched,
  };
}

export function getMemoryDreamDb(): Database.Database {
  if (globalThis.__piMemoryDreamDb) return globalThis.__piMemoryDreamDb;
  const dbPath = resolveDbPath();
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  if (ownsSchemaMigrations()) db.exec(SCHEMA);
  globalThis.__piMemoryDreamDb = db;
  return db;
}

export function closeMemoryDreamDb(): void {
  globalThis.__piMemoryDreamDb?.close();
  globalThis.__piMemoryDreamDb = undefined;
}

export function createSqliteMemoryDreamStore(): MemoryDreamStore {
  return {
    startRun(run) {
      getMemoryDreamDb()
        .prepare(
          `INSERT INTO memory_dream_runs (id, started_at, ended_at, status, session_id, record_path, error, duration_ms, tokens, touched)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status = excluded.status`,
        )
        .run(
          run.id,
          run.startedAt,
          run.endedAt,
          run.status,
          run.sessionId,
          run.recordPath,
          run.error,
          run.durationMs,
          run.tokens,
          run.touched,
        );
    },
    finishRun(id: string, patch: MemoryDreamRunPatch) {
      getMemoryDreamDb()
        .prepare(
          `UPDATE memory_dream_runs
              SET ended_at = ?, status = ?, session_id = ?, record_path = ?, error = ?, duration_ms = ?, tokens = ?, touched = ?
            WHERE id = ?`,
        )
        .run(
          patch.endedAt,
          patch.status,
          patch.sessionId,
          patch.recordPath,
          patch.error,
          patch.durationMs,
          patch.tokens,
          patch.touched,
          id,
        );
    },
    listRuns(limit: number): MemoryDreamRun[] {
      const rows = getMemoryDreamDb()
        .prepare(`SELECT * FROM memory_dream_runs ORDER BY started_at DESC LIMIT ?`)
        .all(Math.max(1, limit)) as DreamRow[];
      return rows.map(toRun);
    },
    getRun(id: string): MemoryDreamRun | null {
      const row = getMemoryDreamDb().prepare(`SELECT * FROM memory_dream_runs WHERE id = ?`).get(id) as
        DreamRow | undefined;
      return row ? toRun(row) : null;
    },
    lastFinishedAt(): string | null {
      const row = getMemoryDreamDb()
        .prepare(
          `SELECT ended_at FROM memory_dream_runs
            WHERE ended_at IS NOT NULL AND status <> 'running'
            ORDER BY ended_at DESC LIMIT 1`,
        )
        .get() as { ended_at: number } | undefined;
      return row ? new Date(row.ended_at).toISOString() : null;
    },
  };
}

let store: MemoryDreamStore | null = null;

export function memoryDreamStore(): MemoryDreamStore {
  store ??= createSqliteMemoryDreamStore();
  return store;
}

export function markInterruptedDreamRuns(now: number): number {
  const db = getMemoryDreamDb();
  const rows = db.prepare(`SELECT id, started_at FROM memory_dream_runs WHERE status = 'running'`).all() as Array<{
    id: string;
    started_at: number;
  }>;
  for (const row of rows) {
    db.prepare(`UPDATE memory_dream_runs SET status = ?, ended_at = ?, error = ?, duration_ms = ? WHERE id = ?`).run(
      "error",
      now,
      "the server restarted while dreaming",
      now - row.started_at,
      row.id,
    );
  }
  if (rows.length > 0) log.warn("marked interrupted dream runs", { count: rows.length });
  return rows.length;
}
