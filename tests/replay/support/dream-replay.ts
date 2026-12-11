import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  createMemoryDreamManager,
  type MemoryDreamManager,
  type MemoryDreamSessionRequest,
} from "@/lib/server/memory-dreams";
import { listMemoryNotes } from "@/lib/server/memory-notes";
import {
  parseMemoryDreamRecord,
  type MemoryDreamRecordView,
  type MemoryDreamRun,
  type MemoryDreamStore,
} from "@/lib/shared/memory-dream";
import {
  renderMemoryDigest,
  serializeMemoryNote,
  type MemoryDigest,
  type MemoryNote,
  type MemoryNoteDraft,
} from "@/lib/shared/memory-note";
import { toSessionRef, type RecordedSession } from "./session-records";
import { performMemoryDreamPlan } from "../../support/dream-plan";

export const REPLAY_CWD = "/replay/project";
export const REPLAY_NOW = "2026-12-31T00:00:00.000Z";

export interface ReplayDreamCall {
  runIndex: number;
  today: string;
  cwd: string;
  prompt: string;
  notes: readonly MemoryNote[];
  sessions: readonly RecordedSession[];
}

export interface ReplayDreamInput {
  root: string;
  sessions: readonly RecordedSession[];
  notes: Readonly<Record<string, MemoryNoteDraft>>;
  dream: (call: ReplayDreamCall) => unknown;
  cwd?: string;
  now?: string;
}

export interface ReplayDreamHarness {
  memoryDir: string;
  notesDir: string;
  archiveDir: string;
  cwd: string;
  manager: MemoryDreamManager;
  dream(): Promise<MemoryDreamRun>;
  notes(): MemoryNote[];
  noteText(file: string): string;
  archivedFiles(): string[];
  archivedText(file: string): string;
  digest(): MemoryDigest;
  notesBytes(): number;
  record(run: MemoryDreamRun): MemoryDreamRecordView;
}

function createReplayStore(): MemoryDreamStore & { runs: MemoryDreamRun[] } {
  const runs: MemoryDreamRun[] = [];
  return {
    runs,
    startRun(run) {
      runs.unshift(run);
    },
    finishRun(id, patch) {
      const index = runs.findIndex((run) => run.id === id);
      if (index >= 0) runs[index] = { ...runs[index], ...patch };
    },
    listRuns(limit) {
      return runs.slice(0, limit);
    },
    getRun(id) {
      return runs.find((run) => run.id === id) ?? null;
    },
    lastFinishedAt() {
      const finished = runs.filter((run) => run.endedAt !== null && run.status !== "running");
      return finished.length === 0 ? null : new Date(finished[0].endedAt!).toISOString();
    },
  };
}

function filesUnder(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const name of names) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files.push(...filesUnder(path));
    else files.push(path);
  }
  return files;
}

export function createReplayDream(input: ReplayDreamInput): ReplayDreamHarness {
  const cwd = input.cwd ?? REPLAY_CWD;
  const now = input.now ?? REPLAY_NOW;
  const memoryDir = join(input.root, "memory");
  const notesDir = join(memoryDir, "notes");
  const archiveDir = join(notesDir, "_archive");
  mkdirSync(notesDir, { recursive: true });
  for (const [file, draft] of Object.entries(input.notes)) {
    writeFileSync(join(notesDir, file), serializeMemoryNote(draft), "utf8");
  }

  const store = createReplayStore();
  const calls: ReplayDreamCall[] = [];

  const runSession = async (request: MemoryDreamSessionRequest) => {
    const call: ReplayDreamCall = {
      runIndex: calls.length,
      today: now.slice(0, 10),
      cwd,
      prompt: request.prompt,
      notes: listMemoryNotes(notesDir).notes,
      sessions: input.sessions,
    };
    calls.push(call);
    const plan = input.dream(call);
    performMemoryDreamPlan({ memoryDir, runId: request.runId, plan });
    mkdirSync(request.workDir, { recursive: true });
    writeFileSync(request.changeListPath, typeof plan === "string" ? plan : JSON.stringify(plan), "utf8");
    return { status: "completed" as const, error: null, sessionId: `replay-${request.runId}`, tokens: 0 };
  };

  const manager = createMemoryDreamManager({
    memoryDir,
    now: () => new Date(now),
    store,
    listSessions: async () => input.sessions.map(toSessionRef),
    runSession,
    pidAlive: () => false,
  });

  const notes = (): MemoryNote[] => listMemoryNotes(notesDir).notes;
  const listFiles = (): string[] => filesUnder(notesDir);

  return {
    memoryDir,
    notesDir,
    archiveDir,
    cwd,
    manager,
    async dream() {
      const started = manager.start();
      if (!started.started) throw new Error(`整理没有启动：${String(started.runningSince)}`);
      const run = await started.done;
      if (run === null) throw new Error("整理没有产出 run");
      return run;
    },
    notes,
    noteText(file) {
      try {
        return readFileSync(join(notesDir, file), "utf8");
      } catch {
        throw new Error(
          `notes/${file} 不存在；当前笔记：${
            notes()
              .map((note) => note.file)
              .join(", ") || "空"
          }`,
        );
      }
    },
    archivedFiles() {
      return filesUnder(archiveDir).map((path) => relative(archiveDir, path));
    },
    archivedText(file) {
      return readFileSync(join(archiveDir, file), "utf8");
    },
    digest() {
      return renderMemoryDigest({ notes: notes(), cwd });
    },
    notesBytes() {
      return listFiles().reduce((total, path) => total + statSync(path).size, 0);
    },
    record(run) {
      const text = manager.readRecord(run.id);
      if (text === null) throw new Error(`run ${run.id} 没有整理记录`);
      return parseMemoryDreamRecord(run.id, text) satisfies MemoryDreamRecordView;
    },
  };
}

export const REPLAY_PLAN_GAPS = [
  { action: "revise", reason: "窗口里没有与记录矛盾的笔记" },
  { action: "extract", reason: "窗口里没有跨会话的共同模式" },
  { action: "merge", reason: "没有重复笔记" },
  { action: "demote", reason: "提要没超预算" },
  { action: "link", reason: "没有悬空引用" },
  { action: "archive", reason: "没有该归档的笔记" },
] as const;

export function replayPlan(input: {
  summary: string;
  changes?: readonly unknown[];
  skipped?: readonly unknown[];
  notDone?: readonly { action: string; reason: string }[];
}): unknown {
  const done = new Set<string>();
  for (const change of input.changes ?? []) {
    const action = (change as { action?: string }).action;
    if (action !== undefined) done.add(action);
  }
  for (const gap of input.notDone ?? []) done.add(gap.action);
  return {
    summary: input.summary,
    changes: input.changes ?? [],
    skipped: input.skipped ?? [],
    notDone: [
      ...(input.notDone ?? []),
      ...REPLAY_PLAN_GAPS.filter((gap) => !done.has(gap.action)).map((gap) => ({ ...gap })),
    ],
  };
}
