import { mkdirSync, readFileSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { writeFileAtomic } from "./atomic-write";
import { listMemoryNotes, readMemoryNote } from "./memory-notes";
import { acquireMemoryDreamLock, readMemoryDreamLock } from "./memory-dream-lock";
import { writeMemoryDreamSandboxPolicy } from "./memory-dream-sandbox";
import { errorMessage } from "@/lib/shared/error-message";
import {
  MEMORY_DREAMS_DIR_NAME,
  MEMORY_DREAM_CHANGES_FILE_NAME,
  MEMORY_DREAM_LIMITS,
  MEMORY_DREAM_LOCK_FILE_NAME,
  memoryDreamLimitHits,
  parseMemoryDreamPlan,
  renderMemoryDreamPrompt,
  renderMemoryDreamRecord,
  selectMemoryDreamWindow,
  toMemoryDreamEnd,
  type MemoryDreamChange,
  type MemoryDreamGap,
  type MemoryDreamLimits,
  type MemoryDreamPlanRead,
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
const UNTOUCHED_REASON = "the dream left this note as it was";
const LEFT_IN_PLACE_REASON = "the note was not archived";
const NOTE_LIMIT_REASON = "the note limit was reached, so the note was put back";
const UNDECLARED_REASON = "changed without being declared";

export interface MemoryDreamSessionRequest {
  runId: string;
  prompt: string;
  timeoutMs: number;
  workDir: string;
  changeListPath: string;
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

function readChangeList(changeListPath: string): MemoryDreamPlanRead {
  let raw: string;
  try {
    raw = readFileSync(changeListPath, "utf8");
  } catch {
    return { plan: null, problems: ["no change list was written"] };
  }
  try {
    return parseMemoryDreamPlan(JSON.parse(raw));
  } catch (error) {
    return { plan: null, problems: [`change list is not valid JSON: ${errorMessage(error)}`] };
  }
}

export interface MemoryDreamSnapshotEntry {
  mtime: string | null;
  content: string | null;
}

export type MemoryDreamSnapshot = Map<string, MemoryDreamSnapshotEntry>;

export interface MemoryDreamReconcileOutcome {
  applied: MemoryDreamChange[];
  skipped: MemoryDreamSkip[];
  undeclared: string[];
  truncated: boolean;
}

function archivedNames(file: string, runId: string): string[] {
  const suffix = runId.slice(0, 8);
  const renamed = file.endsWith(".md") ? `${file.slice(0, -3)}-${suffix}.md` : `${file}-${suffix}`;
  return [file, renamed];
}

function archivedName(file: string, archiveDir: string, runId: string): string | null {
  for (const name of archivedNames(file, runId)) {
    if (readMemoryNote(name, archiveDir) !== null) return name;
  }
  return null;
}

function noteContent(file: string, dir: string): string | null {
  return readMemoryNote(file, dir)?.content ?? null;
}

function notAppliedReason(input: {
  change: MemoryDreamChange;
  notesDir: string;
  snapshot: MemoryDreamSnapshot;
}): string {
  const { change, notesDir, snapshot } = input;
  const current = noteContent(change.file, notesDir);
  if (current === null) return "the note was removed";
  const before = snapshot.get(change.file);
  if (before !== undefined && current === before.content) {
    return change.action === "archive" ? LEFT_IN_PLACE_REASON : UNTOUCHED_REASON;
  }
  return CONFLICT_REASON;
}

function revertChange(input: {
  change: MemoryDreamChange;
  notesDir: string;
  archiveDir: string;
  snapshot: MemoryDreamSnapshot;
  runId: string;
}): void {
  const { change, notesDir, archiveDir, snapshot, runId } = input;
  if (change.action !== "archive") {
    const before = snapshot.get(change.file);
    if (before?.content == null) return;
    writeFileAtomic(join(notesDir, change.file), before.content);
    return;
  }
  const stored = archivedName(change.file, archiveDir, runId);
  if (stored === null) return;
  if (noteContent(change.file, notesDir) !== null) return;
  renameSync(join(archiveDir, stored), join(notesDir, change.file));
}

function isChangeOnDisk(change: MemoryDreamChange, notesDir: string, archiveDir: string, runId: string): boolean {
  if (change.action === "archive") return archivedName(change.file, archiveDir, runId) !== null;
  if (change.note === null) return false;
  return noteContent(change.file, notesDir) === serializeMemoryNote(change.note);
}

function undeclaredChanges(input: {
  notesDir: string;
  snapshot: MemoryDreamSnapshot;
  declared: ReadonlySet<string>;
}): string[] {
  const current = new Map(
    listMemoryNotes(input.notesDir).notes.map((note) => [note.file, noteContent(note.file, input.notesDir)]),
  );
  const undeclared: string[] = [];
  for (const [file, before] of input.snapshot) {
    if (input.declared.has(file)) continue;
    if ((current.get(file) ?? null) !== before.content) undeclared.push(file);
  }
  for (const file of current.keys()) {
    if (!input.snapshot.has(file) && !input.declared.has(file)) undeclared.push(file);
  }
  return undeclared;
}

export function reconcileMemoryDreamChanges(input: {
  memoryDir: string;
  runId: string;
  changes: readonly MemoryDreamChange[];
  declaredSkipped: readonly MemoryDreamSkip[];
  snapshot: MemoryDreamSnapshot;
  noteLimit: number;
}): MemoryDreamReconcileOutcome {
  const notesDir = join(input.memoryDir, MEMORY_NOTES_DIR_NAME);
  const archiveDir = join(notesDir, MEMORY_ARCHIVE_DIR_NAME);
  const applied: MemoryDreamChange[] = [];
  const skipped: MemoryDreamSkip[] = [...input.declaredSkipped];
  const alreadySkipped = new Set(input.declaredSkipped.map((skip) => skip.file));
  let truncated = false;

  for (const change of input.changes) {
    try {
      if (!isChangeOnDisk(change, notesDir, archiveDir, input.runId)) {
        if (!alreadySkipped.has(change.file)) {
          skipped.push({ file: change.file, reason: notAppliedReason({ change, notesDir, snapshot: input.snapshot }) });
        }
        continue;
      }
      if (applied.length >= input.noteLimit) {
        revertChange({ change, notesDir, archiveDir, snapshot: input.snapshot, runId: input.runId });
        skipped.push({ file: change.file, reason: NOTE_LIMIT_REASON });
        truncated = true;
        continue;
      }
      applied.push(change);
    } catch (error) {
      skipped.push({ file: change.file, reason: errorMessage(error) });
    }
  }

  return {
    applied,
    skipped,
    truncated,
    undeclared: undeclaredChanges({
      notesDir,
      snapshot: input.snapshot,
      declared: new Set(input.changes.map((change) => change.file)),
    }),
  };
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
    const changeListPath = join(workDir, MEMORY_DREAM_CHANGES_FILE_NAME);
    const recordPath = join(dreamsDir, `${input.runId}.md`);

    let sessionId: string | null = null;
    let tokens = 0;
    const problems: string[] = [];
    let turnStatus: MemoryDreamTurnStatus = "failed";
    let turnError: string | null = null;
    let window: MemoryDreamWindow = { sessions: [], unverified: [], stale: [] };
    let summary = "";
    let notDone: MemoryDreamGap[] = [];
    let outcome: MemoryDreamReconcileOutcome = { applied: [], skipped: [], undeclared: [], truncated: false };
    const snapshot: MemoryDreamSnapshot = new Map();

    try {
      mkdirSync(workDir, { recursive: true });
      const listing = listMemoryNotes(notesDir);
      for (const note of listing.notes) {
        const record = readMemoryNote(note.file, notesDir);
        snapshot.set(note.file, { mtime: record?.mtime ?? null, content: record?.content ?? null });
      }
      window = selectMemoryDreamWindow({
        sessions: await deps.listSessions(),
        notes: listing.notes,
        since: deps.store.lastFinishedAt(),
        now: deps.now(),
      });
      input.renew();
      try {
        const turn = await deps.runSession({
          runId: input.runId,
          prompt: renderMemoryDreamPrompt({
            memoryDir: deps.memoryDir,
            workDir,
            changeListPath,
            window,
            limits,
          }),
          timeoutMs: limits.durationMs,
          workDir,
          changeListPath,
          sandboxPolicy: writeMemoryDreamSandboxPolicy({
            memoryDir: deps.memoryDir,
            lockPath,
            sessionDirs: deps.readOnlyRoots?.() ?? [],
          }),
        });
        turnStatus = turn.status;
        turnError = turn.error;
        sessionId = turn.sessionId;
        tokens = turn.tokens;
      } catch (error) {
        problems.push(errorMessage(error));
      }

      const read = readChangeList(changeListPath);
      problems.push(...read.problems);
      if (read.plan !== null) {
        summary = read.plan.summary;
        notDone = read.plan.notDone;
        outcome = reconcileMemoryDreamChanges({
          memoryDir: deps.memoryDir,
          runId: input.runId,
          changes: read.plan.changes,
          declaredSkipped: read.plan.skipped,
          snapshot,
          noteLimit: limits.touchedNotes,
        });
      } else {
        outcome = reconcileMemoryDreamChanges({
          memoryDir: deps.memoryDir,
          runId: input.runId,
          changes: [],
          declaredSkipped: [],
          snapshot,
          noteLimit: limits.touchedNotes,
        });
      }
    } catch (error) {
      problems.push(errorMessage(error));
    } finally {
      input.release();
    }

    const endedAt = deps.now().getTime();
    const durationMs = endedAt - input.startedAt;
    const touched = outcome.applied.length;
    if (outcome.undeclared.length > 0) {
      problems.push(`${outcome.undeclared.length} notes ${UNDECLARED_REASON}`);
    }
    const end = toMemoryDreamEnd({
      turnStatus,
      problems,
      hits: memoryDreamLimitHits({
        durationMs,
        tokens,
        touched: outcome.truncated ? limits.touchedNotes : touched,
        limits,
      }),
    });
    const notes = [
      summary,
      ...(turnError === null ? [] : [turnError]),
      ...problems,
      ...outcome.undeclared.map((file) => `- ${file}: ${UNDECLARED_REASON}`),
    ].filter((line) => line !== "");
    writeFileAtomic(
      recordPath,
      renderMemoryDreamRecord({
        runId: input.runId,
        startedAt: input.startedAt,
        endedAt,
        status: end.status,
        sessionId,
        window,
        changes: outcome.applied,
        skipped: outcome.skipped,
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
    return (
      deps.store.getRun(input.runId) ?? {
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
      }
    );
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
