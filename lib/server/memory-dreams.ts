import { mkdirSync, readFileSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { writeFileAtomic } from "./atomic-write";
import { listMemoryNotes, readMemoryNote, writeMemoryNote } from "./memory-notes";
import { acquireMemoryDreamLock, readMemoryDreamLock } from "./memory-dream-lock";
import { writeMemoryDreamSandboxPolicy } from "./memory-dream-sandbox";
import { errorMessage } from "@/lib/shared/error-message";
import {
  MEMORY_DREAMS_DIR_NAME,
  MEMORY_DREAM_LIMITS,
  MEMORY_DREAM_LOCK_FILE_NAME,
  MEMORY_DREAM_PLAN_FILE_NAME,
  memoryDreamLimitHits,
  parseMemoryDreamPlan,
  renderMemoryDreamPrompt,
  renderMemoryDreamRecord,
  selectMemoryDreamWindow,
  toMemoryDreamEnd,
  type MemoryDreamChange,
  type MemoryDreamGap,
  type MemoryDreamLimits,
  type MemoryDreamRun,
  type MemoryDreamSessionRef,
  type MemoryDreamSkip,
  type MemoryDreamStore,
  type MemoryDreamTurnStatus,
  type MemoryDreamWindow,
} from "@/lib/shared/memory-dream";
import { MEMORY_ARCHIVE_DIR_NAME, MEMORY_NOTES_DIR_NAME, serializeMemoryNote } from "@/lib/shared/memory-note";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import { createLogger } from "./logger";

const log = createLogger("memory/dreams");

const CONFLICT_REASON = "the note changed on disk while dreaming";

export interface MemoryDreamSessionRequest {
  runId: string;
  prompt: string;
  timeoutMs: number;
  memoryDir: string;
  notesDir: string;
  workDir: string;
  planPath: string;
  sandboxPolicy: SandboxPolicy;
}

export interface MemoryDreamSessionOutcome {
  status: MemoryDreamTurnStatus;
  error: string | null;
  sessionId: string | null;
  tokens: number;
}

export type MemoryDreamSessionLauncher = (request: MemoryDreamSessionRequest) => Promise<MemoryDreamSessionOutcome>;

export interface MemoryDreamManagerDeps {
  memoryDir: string;
  now: () => Date;
  store: MemoryDreamStore;
  listSessions: () => Promise<MemoryDreamSessionRef[]>;
  runSession: MemoryDreamSessionLauncher;
  readOnlyRoots?: () => readonly string[];
  limits?: MemoryDreamLimits;
  pidAlive?: (pid: number) => boolean;
  staleRenewMs?: number;
}

export interface MemoryDreamStartResult {
  started: boolean;
  runId: string | null;
  runningSince: number | null;
  done: Promise<MemoryDreamRun | null>;
}

export interface MemoryDreamStatus {
  running: { runId: string; startedAt: number } | null;
  last: MemoryDreamRun | null;
}

export interface MemoryDreamManager {
  start(): MemoryDreamStartResult;
  status(): MemoryDreamStatus;
  list(limit?: number): MemoryDreamRun[];
  get(runId: string): MemoryDreamRun | null;
  readRecord(runId: string): string | null;
  idle(): Promise<void>;
}

function readPlan(planPath: string): ReturnType<typeof parseMemoryDreamPlan> {
  let raw: string;
  try {
    raw = readFileSync(planPath, "utf8");
  } catch {
    return { plan: null, problems: ["no plan file was written"] };
  }
  try {
    return parseMemoryDreamPlan(JSON.parse(raw));
  } catch (error) {
    return { plan: null, problems: [`plan is not valid JSON: ${errorMessage(error)}`] };
  }
}

function mtimeOf(file: string, notesDir: string): string | null {
  return readMemoryNote(file, notesDir)?.mtime ?? null;
}

function contentOf(file: string, notesDir: string): string | null {
  return readMemoryNote(file, notesDir)?.content ?? null;
}

function archiveTarget(file: string, archiveDir: string, runId: string): string {
  const existing = readMemoryNote(file, archiveDir);
  if (existing === null) return file;
  const suffix = runId.slice(0, 8);
  return file.endsWith(".md") ? `${file.slice(0, -3)}-${suffix}.md` : `${file}-${suffix}`;
}

export interface MemoryDreamApplyOutcome {
  applied: MemoryDreamChange[];
  skipped: MemoryDreamSkip[];
}

export interface MemoryDreamSnapshot {
  opened: Map<string, string | null>;
  content: Map<string, string | null>;
}

function unchangedSince(snapshot: MemoryDreamSnapshot, file: string, notesDir: string): boolean {
  const opened = snapshot.opened.get(file) ?? null;
  const content = snapshot.content.get(file) ?? null;
  return mtimeOf(file, notesDir) === opened && contentOf(file, notesDir) === content;
}

export function applyMemoryDreamPlan(input: {
  memoryDir: string;
  changes: readonly MemoryDreamChange[];
  snapshot: MemoryDreamSnapshot;
  runId: string;
}): MemoryDreamApplyOutcome {
  const notesDir = join(input.memoryDir, MEMORY_NOTES_DIR_NAME);
  const archiveDir = join(notesDir, MEMORY_ARCHIVE_DIR_NAME);
  const applied: MemoryDreamChange[] = [];
  const skipped: MemoryDreamSkip[] = [];

  for (const change of input.changes) {
    const onDisk = mtimeOf(change.file, notesDir);
    const known = input.snapshot.opened.has(change.file);

    if (change.action === "archive") {
      if (onDisk === null) {
        skipped.push({ file: change.file, reason: "the note was already gone" });
        continue;
      }
      if (!unchangedSince(input.snapshot, change.file, notesDir)) {
        skipped.push({ file: change.file, reason: CONFLICT_REASON });
        continue;
      }
      mkdirSync(archiveDir, { recursive: true });
      renameSync(join(notesDir, change.file), join(archiveDir, archiveTarget(change.file, archiveDir, input.runId)));
      applied.push(change);
      continue;
    }

    if (onDisk === null && known) {
      skipped.push({ file: change.file, reason: "the note was removed by hand" });
      continue;
    }
    if (onDisk !== null && !unchangedSince(input.snapshot, change.file, notesDir)) {
      skipped.push({ file: change.file, reason: CONFLICT_REASON });
      continue;
    }
    const draft = change.note;
    if (draft === null) continue;
    writeMemoryNote(change.file, serializeMemoryNote(draft), { force: true }, notesDir);
    applied.push(change);
  }

  return { applied, skipped };
}

interface ExecuteInput {
  runId: string;
  startedAt: number;
  renew: () => void;
  release: () => void;
}

export function createMemoryDreamManager(deps: MemoryDreamManagerDeps): MemoryDreamManager {
  const limits = deps.limits ?? MEMORY_DREAM_LIMITS;
  const notesDir = join(deps.memoryDir, MEMORY_NOTES_DIR_NAME);
  const dreamsDir = join(deps.memoryDir, MEMORY_DREAMS_DIR_NAME);
  const lockPath = join(deps.memoryDir, MEMORY_DREAM_LOCK_FILE_NAME);
  let current: { runId: string; startedAt: number; done: Promise<MemoryDreamRun | null> } | null = null;

  async function execute(input: ExecuteInput): Promise<MemoryDreamRun> {
    const workDir = join(dreamsDir, input.runId);
    const planPath = join(workDir, MEMORY_DREAM_PLAN_FILE_NAME);
    const recordPath = join(dreamsDir, `${input.runId}.md`);

    let sessionId: string | null = null;
    let tokens = 0;
    let problems: string[] = [];
    let turnStatus: MemoryDreamTurnStatus = "failed";
    let turnError: string | null = null;
    let window: MemoryDreamWindow = { sessions: [], unverified: [], stale: [] };
    let applied: MemoryDreamChange[] = [];
    let skipped: MemoryDreamSkip[] = [];
    let notDone: MemoryDreamGap[] = [];
    let summary = "";
    const snapshot: MemoryDreamSnapshot = { opened: new Map(), content: new Map() };

    try {
      mkdirSync(workDir, { recursive: true });
      const listing = listMemoryNotes(notesDir);
      for (const note of listing.notes) {
        snapshot.opened.set(note.file, mtimeOf(note.file, notesDir));
        snapshot.content.set(note.file, contentOf(note.file, notesDir));
      }
      window = selectMemoryDreamWindow({
        sessions: await deps.listSessions(),
        notes: listing.notes,
        since: deps.store.lastFinishedAt(),
        now: deps.now(),
      });
      input.renew();
      const outcome = await deps.runSession({
        runId: input.runId,
        prompt: renderMemoryDreamPrompt({
          memoryDir: deps.memoryDir,
          workDir,
          planPath,
          window,
          limits,
        }),
        timeoutMs: limits.durationMs,
        memoryDir: deps.memoryDir,
        notesDir,
        workDir,
        planPath,
        sandboxPolicy: writeMemoryDreamSandboxPolicy({
          workDir,
          notesDir,
          sessionDirs: deps.readOnlyRoots?.() ?? [],
        }),
      });
      turnStatus = outcome.status;
      turnError = outcome.error;
      sessionId = outcome.sessionId;
      tokens = outcome.tokens;

      const read = readPlan(planPath);
      problems = read.problems;
      if (read.plan !== null) {
        summary = read.plan.summary;
        notDone = read.plan.notDone;
        skipped = [...read.plan.skipped];
        if (read.problems.length === 0) {
          const result = applyMemoryDreamPlan({
            memoryDir: deps.memoryDir,
            changes: read.plan.changes,
            snapshot,
            runId: input.runId,
          });
          applied = result.applied;
          skipped = [...skipped, ...result.skipped];
        }
      }
    } catch (error) {
      problems = [...problems, errorMessage(error)];
    } finally {
      input.release();
    }

    const endedAt = deps.now().getTime();
    const durationMs = endedAt - input.startedAt;
    const touched = applied.length;
    const end = toMemoryDreamEnd({
      turnStatus,
      problems,
      hits: memoryDreamLimitHits({ durationMs, tokens, touched, limits }),
    });
    const notes = [summary, ...(turnError === null ? [] : [turnError]), ...problems].filter((line) => line !== "");
    writeFileAtomic(
      recordPath,
      renderMemoryDreamRecord({
        runId: input.runId,
        startedAt: input.startedAt,
        endedAt,
        status: end.status,
        sessionId,
        window,
        changes: applied,
        skipped,
        notDone,
        notes: notes.join("\n"),
      }),
    );
    deps.store.finishRun(input.runId, {
      endedAt,
      status: end.status,
      sessionId,
      recordPath,
      error: end.error,
      durationMs,
      tokens,
      touched,
    });
    log.info("dream finished", { runId: input.runId, status: end.status, touched, durationMs });
    return deps.store.getRun(input.runId) ?? {
      id: input.runId,
      startedAt: input.startedAt,
      endedAt,
      status: end.status,
      sessionId,
      recordPath,
      error: end.error,
      durationMs,
      tokens,
      touched,
    };
  }

  function start(): MemoryDreamStartResult {
    if (current !== null) {
      return { started: false, runId: null, runningSince: current.startedAt, done: Promise.resolve(null) };
    }
    const startedAt = deps.now().getTime();
    const runId = randomUUID();
    const lock = acquireMemoryDreamLock({
      lockPath,
      runId,
      now: () => deps.now().getTime(),
      deadlineMs: limits.durationMs + 60_000,
      ...(deps.pidAlive ? { pidAlive: deps.pidAlive } : {}),
      ...(deps.staleRenewMs !== undefined ? { staleRenewMs: deps.staleRenewMs } : {}),
    });
    if (lock === null) {
      const existing = readMemoryDreamLock(lockPath);
      log.info("dream refused: another dream holds the lock", { lockPath });
      return {
        started: false,
        runId: null,
        runningSince: existing?.startedAt ?? null,
        done: Promise.resolve(null),
      };
    }

    try {
      deps.store.startRun({
        id: runId,
        startedAt,
        endedAt: null,
        status: "running",
        sessionId: null,
        recordPath: null,
        error: null,
        durationMs: null,
        tokens: null,
        touched: null,
      });
    } catch (error) {
      lock.release();
      throw error;
    }

    const done = execute({
      runId,
      startedAt,
      renew: () => lock.renew(),
      release: () => lock.release(),
    })
      .catch((error) => {
        log.error("dream crashed", { runId, error: errorMessage(error) });
        return null;
      })
      .finally(() => {
        if (current?.runId === runId) current = null;
      });
    current = { runId, startedAt, done };
    log.info("dream started", { runId });
    return { started: true, runId, runningSince: startedAt, done };
  }

  return {
    start,
    status() {
      const running = current === null ? null : { runId: current.runId, startedAt: current.startedAt };
      const last = deps.store.listRuns(1)[0] ?? null;
      return { running, last };
    },
    list(limit = 20) {
      return deps.store.listRuns(limit);
    },
    get(runId) {
      return deps.store.getRun(runId);
    },
    readRecord(runId) {
      const run = deps.store.getRun(runId);
      if (run?.recordPath == null) return null;
      try {
        return readFileSync(run.recordPath, "utf8");
      } catch {
        return null;
      }
    },
    async idle() {
      await current?.done;
    },
  };
}

