import { describe, expect, it } from "vitest";
import {
  MEMORY_DREAM_ACTIONS,
  MEMORY_DREAM_LIMITS,
  memoryDreamLimitHits,
  parseMemoryDreamPlan,
  parseMemoryDreamRecord,
  renderMemoryDreamPrompt,
  renderMemoryDreamRecord,
  selectMemoryDreamWindow,
  toMemoryDreamEnd,
  type MemoryDreamChange,
  type MemoryDreamSessionRef,
  type MemoryDreamWindow,
} from "@/lib/shared/memory-dream";
import { serializeMemoryNote, type MemoryNote } from "@/lib/shared/memory-note";

function note(overrides: Partial<MemoryNote> = {}): MemoryNote {
  return {
    file: "bottleneck.md",
    title: "内存是唯一瓶颈",
    summary: "8G 内存",
    scope: "machine",
    state: "verified",
    checked: "2026-12-01",
    sources: ["s1:e1"],
    pinned: false,
    body: "正文",
    ...overrides,
  };
}

function session(overrides: Partial<MemoryDreamSessionRef> = {}): MemoryDreamSessionRef {
  return {
    sessionId: "s1",
    title: "会话一",
    path: "/agent/sessions/--x--/a.jsonl",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

const NOW = new Date("2026-12-31T00:00:00.000Z");

const NOT_DONE_ALL = MEMORY_DREAM_ACTIONS.map((action) => ({ action, reason: "本窗口不需要" }));

function plan(overrides: Record<string, unknown> = {}) {
  return {
    summary: "一次整理",
    changes: [
      {
        action: "revise",
        file: "bottleneck.md",
        reason: "记录里写的是 16G",
        note: {
          title: "内存是唯一瓶颈",
          summary: "16G 内存",
          scope: "machine",
          state: "verified",
          checked: "2026-12-30",
          sources: ["s1:e1"],
          pinned: false,
          body: "本机 16G。",
        },
      },
    ],
    skipped: [{ file: "other.md", reason: "记录不可读" }],
    notDone: NOT_DONE_ALL.filter((gap) => gap.action !== "revise"),
    ...overrides,
  };
}

describe("memory dream input window", () => {
  it("takes only sessions changed since the last dream", () => {
    const window = selectMemoryDreamWindow({
      sessions: [
        session({ sessionId: "old", updatedAt: "2026-12-01T00:00:00.000Z" }),
        session({ sessionId: "new", updatedAt: "2026-12-20T00:00:00.000Z" }),
      ],
      notes: [],
      since: "2026-12-10T00:00:00.000Z",
      now: NOW,
    });

    expect(window.sessions.map((entry) => entry.sessionId)).toEqual(["new"]);
  });

  it("takes every session when no dream ran before", () => {
    const window = selectMemoryDreamWindow({
      sessions: [
        session({ sessionId: "a", updatedAt: "2026-01-01T00:00:00.000Z" }),
        session({ sessionId: "b", updatedAt: "2026-12-20T00:00:00.000Z" }),
      ],
      notes: [],
      since: null,
      now: NOW,
    });

    expect(window.sessions.map((entry) => entry.sessionId)).toEqual(["b", "a"]);
  });

  it("takes every unverified note and every note checked more than 90 days ago", () => {
    const window = selectMemoryDreamWindow({
      sessions: [],
      notes: [
        note({ file: "fresh.md", state: "verified", checked: "2026-12-20" }),
        note({ file: "stale.md", state: "verified", checked: "2026-08-01" }),
        note({ file: "guess.md", state: "unverified", checked: null }),
        note({ file: "guess-checked.md", state: "unverified", checked: "2026-12-28" }),
      ],
      since: null,
      now: NOW,
    });

    expect(window.stale).toEqual(["stale.md"]);
    expect(window.unverified).toEqual(["guess-checked.md", "guess.md"]);
  });
});

describe("memory dream plan validation", () => {
  it("accepts a plan where every action is done or reported", () => {
    const read = parseMemoryDreamPlan(plan());

    expect(read.problems).toEqual([]);
    expect(read.plan?.changes[0]).toMatchObject({ action: "revise", file: "bottleneck.md" });
  });

  it("reports an action that is neither done nor declared", () => {
    const read = parseMemoryDreamPlan(
      plan({ notDone: NOT_DONE_ALL.filter((gap) => gap.action !== "revise" && gap.action !== "merge") }),
    );

    expect(read.problems).toContain("merge: neither done nor reported as skipped");
  });

  it("rejects a note change without a source", () => {
    const read = parseMemoryDreamPlan(
      plan({
        changes: [
          {
            action: "extract",
            file: "new.md",
            reason: "多个会话都这样",
            note: {
              title: "新笔记",
              summary: "摘要",
              scope: "machine",
              state: "verified",
              checked: "2026-12-30",
              sources: [],
              pinned: false,
              body: "",
            },
          },
        ],
        notDone: NOT_DONE_ALL.filter((gap) => gap.action !== "extract"),
      }),
    );

    expect(read.problems.join("\n")).toContain("a change needs at least one source");
  });

  it("rejects an archive change that also carries a body", () => {
    const read = parseMemoryDreamPlan(
      plan({
        changes: [{ action: "archive", file: "old.md", reason: "被推翻", note: { title: "x" } }],
        notDone: NOT_DONE_ALL.filter((gap) => gap.action !== "archive"),
      }),
    );

    expect(read.problems.join("\n")).toContain("archive is a move");
  });

  it("rejects unknown actions and the same file changed twice", () => {
    const read = parseMemoryDreamPlan(
      plan({
        changes: [
          { action: "delete", file: "old.md", reason: "没用" },
          plan().changes[0],
          plan().changes[0],
        ],
      }),
    );

    expect(read.problems.join("\n")).toContain("unknown action delete");
    expect(read.problems.join("\n")).toContain("bottleneck.md: changed twice in one plan");
  });
});

describe("memory dream record", () => {
  const window: MemoryDreamWindow = {
    sessions: [session()],
    unverified: ["other.md"],
    stale: [],
  };

  const changes: MemoryDreamChange[] = [
    {
      action: "revise",
      file: "bottleneck.md",
      reason: "记录里写的是 16G — 我原来记反了",
      note: {
        title: "内存是唯一瓶颈",
        summary: "16G 内存",
        scope: "machine",
        state: "verified",
        checked: "2026-12-30",
        sources: ["s1:e1", "s2:e9"],
        pinned: false,
        body: "本机 16G。",
      },
    },
    { action: "archive", file: "old.md", reason: "与主线重复", note: null },
  ];

  it("round-trips changes, skips and gaps through the file it writes", () => {
    const text = renderMemoryDreamRecord({
      runId: "run-1",
      startedAt: Date.parse("2026-12-30T10:00:00.000Z"),
      endedAt: Date.parse("2026-12-30T10:05:00.000Z"),
      status: "success",
      sessionId: "session-9",
      window,
      changes,
      skipped: [{ file: "other.md", reason: "来源会话读不到" }],
      notDone: [{ action: "merge", reason: "没有重复笔记" }],
      notes: "这次只校订了一条。",
    });

    const record = parseMemoryDreamRecord("run-1", text);

    expect(record.changes).toEqual([
      {
        action: "revise",
        file: "bottleneck.md",
        reason: "记录里写的是 16G — 我原来记反了",
        sources: ["s1:e1", "s2:e9"],
      },
      { action: "archive", file: "old.md", reason: "与主线重复", sources: [] },
    ]);
    expect(record.skipped).toEqual([{ file: "other.md", reason: "来源会话读不到" }]);
    expect(record.notDone).toEqual([{ action: "merge", reason: "没有重复笔记" }]);
    expect(text).toContain("- status: success");
    expect(text).toContain("- window: 1 sessions, 1 unverified, 0 stale");
  });

  it("keeps the note bodies out of the record and lists every changed file once", () => {
    const text = renderMemoryDreamRecord({
      runId: "run-2",
      startedAt: 0,
      endedAt: 1,
      status: "unfinished",
      sessionId: null,
      window: { sessions: [], unverified: [], stale: [] },
      changes,
      skipped: [],
      notDone: [],
      notes: "",
    });

    expect(text).not.toContain("本机 16G。");
    expect(serializeMemoryNote(changes[0].note!)).toContain("本机 16G。");
    expect(text).toContain("- session: none");
    expect(text).toContain("- none");
  });
});

describe("memory dream end", () => {
  const noHits = { duration: false, tokens: false, touched: false };

  it("counts a dream as unfinished when a limit was reached", () => {
    const hits = memoryDreamLimitHits({
      durationMs: 1000,
      tokens: 10,
      touched: MEMORY_DREAM_LIMITS.touchedNotes + 1,
    });

    expect(hits).toEqual({ duration: false, tokens: false, touched: true });
    expect(toMemoryDreamEnd({ turnStatus: "completed", problems: [], hits })).toEqual({
      status: "unfinished",
      error: "note limit reached",
    });
  });

  it("keeps a timed out dream's work as unfinished and calls a failed run an error", () => {
    expect(toMemoryDreamEnd({ turnStatus: "timeout", problems: [], hits: noHits }).status).toBe("unfinished");
    expect(toMemoryDreamEnd({ turnStatus: "failed", problems: [], hits: noHits }).status).toBe("error");
    expect(toMemoryDreamEnd({ turnStatus: "completed", problems: ["plan not found"], hits: noHits })).toEqual({
      status: "unfinished",
      error: "plan not found",
    });
  });
});

describe("memory dream prompt", () => {
  it("names the change list path, the writable notes and every window item", () => {
    const prompt = renderMemoryDreamPrompt({
      memoryDir: "/data/memory",
      workDir: "/data/memory/dreams/run-1",
      changeListPath: "/data/memory/dreams/run-1/changes.json",
      window: {
        sessions: [session({ sessionId: "sess-42" })],
        unverified: ["guess.md"],
        stale: ["stale.md"],
      },
    });

    expect(prompt).toContain("/data/memory/dreams/run-1/changes.json");
    expect(prompt).toContain("/data/memory/notes and ");
    expect(prompt).toContain("/data/memory/notes/_archive");
    expect(prompt).toContain("sess-42");
    expect(prompt).toContain("guess.md");
    expect(prompt).toContain("stale.md");
    expect(prompt).toContain(`at most ${MEMORY_DREAM_LIMITS.touchedNotes} notes touched`);
    expect(prompt).toContain("Nothing is deleted");
  });
});
