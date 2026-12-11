import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createMemoryDreamManager,
  type MemoryDreamManager,
  type MemoryDreamSessionRequest,
} from "@/lib/server/memory-dreams";
import { parseMemoryDreamRecord, type MemoryDreamRun, type MemoryDreamStore } from "@/lib/shared/memory-dream";
import { serializeMemoryNote, type MemoryNoteDraft } from "@/lib/shared/memory-note";
import { performMemoryDreamPlan } from "../support/dream-plan";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function memoryDir(): string {
  const root = mkdtempSync(join(tmpdir(), "pi-work-dream-"));
  created.push(root);
  const dir = join(root, "memory");
  mkdirSync(join(dir, "notes"), { recursive: true });
  return dir;
}

function draft(overrides: Partial<MemoryNoteDraft> = {}): MemoryNoteDraft {
  return {
    title: "内存是唯一瓶颈",
    summary: "8G 内存",
    scope: "machine",
    state: "verified",
    checked: "2026-12-01",
    sources: ["s1:e1"],
    pinned: false,
    body: "本机 8G。",
    ...overrides,
  };
}

function seedNote(dir: string, file: string, note: MemoryNoteDraft): void {
  writeFileSync(join(dir, "notes", file), serializeMemoryNote(note));
}

function createFakeStore(): MemoryDreamStore & { runs: MemoryDreamRun[] } {
  const runs: MemoryDreamRun[] = [];
  return {
    runs,
    startRun(run) {
      runs.unshift(run);
    },
    finishRun(id, patch) {
      const index = runs.findIndex((run) => run.id === id);
      if (index < 0) return;
      runs[index] = { ...runs[index], ...patch };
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

const ALL_NOT_DONE = [
  { action: "revise", reason: "没有要改的笔记" },
  { action: "extract", reason: "窗口里没有跨会话的共同模式" },
  { action: "merge", reason: "没有重复笔记" },
  { action: "demote", reason: "提要没超预算" },
  { action: "link", reason: "没有悬空引用" },
  { action: "archive", reason: "没有该归档的笔记" },
];

interface Harness {
  dir: string;
  manager: MemoryDreamManager;
  store: MemoryDreamStore & { runs: MemoryDreamRun[] };
  requests: MemoryDreamSessionRequest[];
}

function harness(options: {
  plan?: () => unknown;
  whenActing?: (request: MemoryDreamSessionRequest, memoryDir: string) => Promise<void> | void;
  hold?: readonly string[];
  failSession?: string;
  sessions?: Array<{ sessionId: string; title: string; path: string; updatedAt: string }>;
  limits?: { durationMs: number; tokens: number; touchedNotes: number };
  now?: () => Date;
  beforeSession?: MemoryDreamRun[];
}): Harness {
  const dir = memoryDir();
  const store = createFakeStore();
  for (const run of options.beforeSession ?? []) store.runs.push(run);
  const requests: MemoryDreamSessionRequest[] = [];
  const sessions = options.sessions ?? [];

  const runSession = async (request: MemoryDreamSessionRequest) => {
    requests.push(request);
    await options.whenActing?.(request, dir);
    mkdirSync(request.workDir, { recursive: true });
    const plan = options.plan?.() ?? buildPlan([]);
    performMemoryDreamPlan({ memoryDir: dir, runId: request.runId, plan, hold: options.hold ?? [] });
    writeFileSync(request.changeListPath, typeof plan === "string" ? plan : JSON.stringify(plan));
    if (options.failSession !== undefined) throw new Error(options.failSession);
    return { status: "completed" as const, error: null, sessionId: "dream-session", tokens: 1000 };
  };

  const manager = createMemoryDreamManager({
    memoryDir: dir,
    now: options.now ?? (() => new Date("2026-12-31T00:00:00.000Z")),
    store,
    listSessions: async () => sessions,
    runSession,
    readOnlyRoots: () => ["/agent/sessions"],
    pidAlive: () => false,
    ...(options.limits ? { limits: options.limits } : {}),
  });

  return { dir, manager, store, requests };
}

function buildPlan(changes: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    summary: "一次整理",
    changes,
    skipped: [],
    notDone: ALL_NOT_DONE,
    ...overrides,
  };
}

function reviseChange(file: string, note: MemoryNoteDraft, reason = "记录里写的是 16G") {
  return { action: "revise", file, reason, note };
}

describe("memory dreaming", () => {
  it("hands the session only the window it should work on", async () => {
    const h = harness({
      sessions: [
        {
          sessionId: "before",
          title: "旧会话",
          path: "/agent/sessions/a.jsonl",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
        { sessionId: "after", title: "新会话", path: "/agent/sessions/b.jsonl", updatedAt: "2026-12-20T00:00:00.000Z" },
      ],
      beforeSession: [
        {
          id: "old-run",
          startedAt: Date.parse("2026-12-10T00:00:00.000Z"),
          endedAt: Date.parse("2026-12-10T00:05:00.000Z"),
          status: "success",
          sessionId: "old-session",
          recordPath: null,
          error: null,
          durationMs: 300_000,
          tokens: 100,
          touched: 1,
        },
      ],
    });
    seedNote(h.dir, "stale.md", draft({ title: "老笔记", checked: "2026-08-01" }));
    seedNote(h.dir, "guess.md", draft({ title: "猜测", state: "unverified", sources: [], checked: null }));
    seedNote(h.dir, "fresh.md", draft({ title: "新笔记", checked: "2026-12-28" }));

    h.manager.start();
    await h.manager.idle();

    const prompt = h.requests[0].prompt;
    expect(prompt).toContain("after");
    expect(prompt).not.toContain("before (");
    expect(prompt).toContain("stale.md");
    expect(prompt).toContain("guess.md");
    expect(prompt).not.toContain("fresh.md");
  });

  it("lets the session write notes and the archive, keeping sessions and the lock read-only", async () => {
    const h = harness({});
    seedNote(h.dir, "bottleneck.md", draft());

    h.manager.start();
    await h.manager.idle();

    const roots = h.requests[0].sandboxPolicy.roots;
    expect(roots?.writable).toEqual([join(h.dir, "notes"), join(h.dir, "notes", "_archive"), join(h.dir, "dreams")]);
    expect(roots?.readOnly).toContain(join(h.dir, ".dream.lock"));
    expect(roots?.readOnly).toContain("/agent/sessions");
  });

  it("refuses a second dream while one is running", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const h = harness({ whenActing: () => gate });

    const first = h.manager.start();
    expect(first.started).toBe(true);
    await Promise.resolve();

    const second = h.manager.start();

    expect(second.started).toBe(false);
    expect(second.runningSince).not.toBe(null);
    expect(h.manager.status().running?.runId).toBe(first.runId);
    expect(h.requests).toHaveLength(1);

    release();
    await h.manager.idle();
    expect(h.manager.status().running).toBeNull();
    expect(h.manager.start().started).toBe(true);
  });

  it("credits the notes the session wrote and the note it archived", async () => {
    const h = harness({
      plan: () =>
        buildPlan([
          reviseChange("bottleneck.md", draft({ summary: "16G 内存", body: "本机 16G。", checked: "2026-12-30" })),
          { action: "archive", file: "old.md", reason: "与主线重复", sources: [] },
        ]),
    });
    seedNote(h.dir, "bottleneck.md", draft());
    seedNote(h.dir, "old.md", draft({ title: "旧笔记", body: "别丢这句" }));

    const run = await h.manager.start().done;

    expect(run?.status).toBe("success");
    expect(readFileSync(join(h.dir, "notes", "bottleneck.md"), "utf8")).toContain("16G");
    expect(existsSync(join(h.dir, "notes", "old.md"))).toBe(false);
    expect(readFileSync(join(h.dir, "notes", "_archive", "old.md"), "utf8")).toContain("别丢这句");

    const record = parseMemoryDreamRecord(run!.id, h.manager.readRecord(run!.id)!);
    expect(record.changes.map((change) => `${change.action}:${change.file}`)).toEqual([
      "revise:bottleneck.md",
      "archive:old.md",
    ]);
    expect(record.changes[0].sources).toEqual(["s1:e1"]);
    expect(record.changes[0].reason).toBe("记录里写的是 16G");
    expect(run?.recordPath).toBe(join(h.dir, "dreams", `${run!.id}.md`));
  });

  it("records the note a foreground session kept as skipped and credits the rest", async () => {
    const h = harness({
      hold: ["bottleneck.md"],
      plan: () =>
        buildPlan(
          [
            reviseChange("bottleneck.md", draft({ summary: "整理写的" })),
            reviseChange("other.md", draft({ title: "另一条", summary: "整理写的" })),
          ],
          { skipped: [{ file: "bottleneck.md", reason: "the note changed on disk while dreaming" }] },
        ),
      whenActing: (_request, dir) => {
        writeFileSync(join(dir, "notes", "bottleneck.md"), serializeMemoryNote(draft({ summary: "人改的" })));
      },
    });
    seedNote(h.dir, "bottleneck.md", draft());
    seedNote(h.dir, "other.md", draft({ title: "另一条" }));

    const run = await h.manager.start().done;

    expect(run?.status).toBe("success");
    expect(readFileSync(join(h.dir, "notes", "bottleneck.md"), "utf8")).toContain("人改的");
    expect(readFileSync(join(h.dir, "notes", "other.md"), "utf8")).toContain("整理写的");
    const record = parseMemoryDreamRecord(run!.id, h.manager.readRecord(run!.id)!);
    expect(record.changes.map((change) => change.file)).toEqual(["other.md"]);
    expect(record.skipped.map((skip) => skip.file).sort()).toEqual(["bottleneck.md"]);
  });

  it("puts back the notes beyond the note limit and records an unfinished dream", async () => {
    const h = harness({
      limits: { durationMs: 300_000, tokens: 100_000, touchedNotes: 1 },
      plan: () =>
        buildPlan([
          reviseChange("a.md", draft({ title: "A", summary: "整理写的" })),
          reviseChange("b.md", draft({ title: "B", summary: "整理写的" })),
        ]),
    });
    seedNote(h.dir, "a.md", draft({ title: "A" }));
    seedNote(h.dir, "b.md", draft({ title: "B" }));

    const run = await h.manager.start().done;

    expect(run).toMatchObject({ status: "unfinished", touched: 1, error: "note limit reached" });
    expect(readFileSync(join(h.dir, "notes", "a.md"), "utf8")).toContain("整理写的");
    expect(readFileSync(join(h.dir, "notes", "b.md"), "utf8")).toContain("8G 内存");
    const record = parseMemoryDreamRecord(run!.id, h.manager.readRecord(run!.id)!);
    expect(record.skipped.map((skip) => skip.file)).toEqual(["b.md"]);
  });

  it("records an unfinished dream when the token limit is reached", async () => {
    const h = harness({ limits: { durationMs: 300_000, tokens: 1_000, touchedNotes: 12 } });
    seedNote(h.dir, "bottleneck.md", draft());

    const run = await h.manager.start().done;

    expect(run).toMatchObject({ status: "unfinished", error: "token limit reached" });
  });

  it("keeps the changes it can see when the session dies after writing notes", async () => {
    const h = harness({
      failSession: "dream session exploded",
      plan: () => buildPlan([reviseChange("a.md", draft({ summary: "整理写的" }))]),
    });
    seedNote(h.dir, "a.md", draft());

    const run = await h.manager.start().done;

    expect(run?.status).toBe("error");
    const record = parseMemoryDreamRecord(run!.id, h.manager.readRecord(run!.id)!);
    expect(record.changes.map((change) => change.file)).toEqual(["a.md"]);
    expect(readFileSync(join(h.dir, "notes", "a.md"), "utf8")).toContain("整理写的");
  });

  it("reports a note the session wrote but never declared", async () => {
    const h = harness({
      plan: () => buildPlan([]),
      whenActing: (_request, dir) => {
        writeFileSync(join(dir, "notes", "a.md"), serializeMemoryNote(draft({ summary: "偷偷写的" })));
      },
    });
    seedNote(h.dir, "a.md", draft());

    const run = await h.manager.start().done;

    expect(run?.status).toBe("unfinished");
    expect(h.manager.readRecord(run!.id)).toContain("changed without being declared");
  });

  it("leaves nothing half-written and frees the lock when the change list is unusable", async () => {
    const h = harness({ plan: () => "{ not json" });
    seedNote(h.dir, "bottleneck.md", draft());

    const run = await h.manager.start().done;

    expect(run?.status).toBe("unfinished");
    expect(run?.error).toContain("change list is not valid JSON");
    expect(readFileSync(join(h.dir, "notes", "bottleneck.md"), "utf8")).toContain("本机 8G。");
    expect(readdirSync(join(h.dir, "notes"))).toEqual(["bottleneck.md"]);
    expect(existsSync(join(h.dir, ".dream.lock"))).toBe(false);
    expect(h.manager.start().started).toBe(true);
  });

  it("dreams normally after a crash left the lock file behind", async () => {
    const h = harness({});
    seedNote(h.dir, "bottleneck.md", draft());
    writeFileSync(
      join(h.dir, ".dream.lock"),
      `${JSON.stringify({
        pid: 999_999,
        runId: "crashed",
        startedAt: Date.parse("2026-12-30T00:00:00.000Z"),
        renewedAt: Date.parse("2026-12-30T00:00:00.000Z"),
        deadlineAt: Date.parse("2026-12-30T00:10:00.000Z"),
      })}\n`,
    );

    const run = await h.manager.start().done;

    expect(run?.status).toBe("success");
    expect(existsSync(join(h.dir, ".dream.lock"))).toBe(false);
  });

  it("frees the lock when the run cannot be recorded", () => {
    const h = harness({});
    const recordRun = h.store.startRun;
    h.store.startRun = () => {
      throw new Error("the run cannot be recorded");
    };

    expect(() => h.manager.start()).toThrow("the run cannot be recorded");
    expect(existsSync(join(h.dir, ".dream.lock"))).toBe(false);

    h.store.startRun = recordRun;
    expect(h.manager.start().started).toBe(true);
  });

  it("writes one record per run under dreams and keeps the history ordered", async () => {
    let clock = Date.parse("2026-12-31T00:00:00.000Z");
    const h = harness({ now: () => new Date(clock) });
    seedNote(h.dir, "bottleneck.md", draft());

    await h.manager.start().done;
    clock += 60_000;
    await h.manager.start().done;

    const runs = h.manager.list();
    expect(runs).toHaveLength(2);
    expect(runs[0].startedAt).toBeGreaterThan(runs[1].startedAt);
    expect(readdirSync(join(h.dir, "dreams")).filter((file) => file.endsWith(".md"))).toHaveLength(2);
    expect(h.manager.status().last?.id).toBe(runs[0].id);
    expect(statSync(join(h.dir, "dreams", `${runs[1].id}.md`)).isFile()).toBe(true);
  });
});
