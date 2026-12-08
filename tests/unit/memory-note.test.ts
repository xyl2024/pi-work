import { describe, expect, it } from "vitest";
import {
  clampMemoryBody,
  clampMemorySummary,
  isMemoryNoteVisibleInScope,
  MEMORY_BODY_MAX,
  MEMORY_DIGEST_BUDGET,
  MEMORY_DIGEST_HEADING,
  MEMORY_SUMMARY_MAX,
  orderMemoryNotesForDigest,
  parseMemoryNote,
  planMemoryNotesMigration,
  renderMemoryDigest,
  renderMemoryDigestLine,
  renderMemoryEmptyState,
  renderMemoryInjectionBlock,
  renderMemoryNoteGuidance,
  serializeMemoryNote,
  type MemoryNote,
  type MemoryNoteDraft,
} from "@/lib/shared/memory-note";

const NOTES_DIR = "/data/pi-work/memory/notes";

function note(overrides: Partial<MemoryNote> & { file: string }): MemoryNote {
  return {
    title: "标题",
    summary: "摘要",
    scope: "machine",
    state: "verified",
    checked: "2026-12-06",
    sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
    pinned: false,
    body: "正文",
    ...overrides,
  };
}

function draft(overrides: Partial<MemoryNoteDraft> = {}): MemoryNoteDraft {
  return {
    title: "内存是唯一瓶颈",
    summary: "8G 内存，重活先看内存再动手",
    scope: "machine",
    state: "verified",
    checked: "2026-12-06",
    sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
    pinned: false,
    body: "本机只有 8G 内存。",
    ...overrides,
  };
}

describe("memory note codec", () => {
  it("round-trips a note through serialize and parse", () => {
    const parsed = parseMemoryNote("bottleneck.md", serializeMemoryNote(draft()));

    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.note).toEqual({
      file: "bottleneck.md",
      title: "内存是唯一瓶颈",
      summary: "8G 内存，重活先看内存再动手",
      scope: "machine",
      state: "verified",
      checked: "2026-12-06",
      sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
      pinned: false,
      body: "本机只有 8G 内存。",
    });
  });

  it("skips a note whose frontmatter is missing and reports it instead of throwing", () => {
    const parsed = parseMemoryNote("bare.md", "只有正文，没有头");

    expect(parsed.note).toBeNull();
    expect(parsed.diagnostics.join("\n")).toContain("bare.md");
    expect(parsed.diagnostics[0]).toContain("frontmatter");
  });

  it("skips a note whose frontmatter is unterminated or lacks a title", () => {
    expect(parseMemoryNote("open.md", "---\ntitle: x\n").note).toBeNull();
    expect(parseMemoryNote("untitled.md", "---\nsummary: 有摘要\n---\n正文").note).toBeNull();
    expect(parseMemoryNote("unfilled.md", "---\ntitle: 有标题\n---\n正文").note).toBeNull();
  });

  it("keeps quoted scalars and multi-line sources intact", () => {
    const raw = [
      "---",
      'title: "内存: 唯一瓶颈"',
      "summary: 摘要",
      "scope: cwd:/home/alone/project",
      "state: verified",
      "checked: 2026-01-02",
      "sources:",
      "  - 01a24ab9-0000-7000-8000-000000000000:7fbad798",
      "  - 01a24ab9-0000-7000-8000-000000000001:11223344",
      "pinned: true",
      "---",
      "正文",
    ].join("\n");

    const parsed = parseMemoryNote("quoted.md", raw);

    expect(parsed.note).toMatchObject({
      title: "内存: 唯一瓶颈",
      scope: "cwd:/home/alone/project",
      pinned: true,
      sources: [
        "01a24ab9-0000-7000-8000-000000000000:7fbad798",
        "01a24ab9-0000-7000-8000-000000000001:11223344",
      ],
      body: "正文",
    });
  });

  it("downgrades a note without sources to unverified, even when it claims otherwise", () => {
    const parsed = parseMemoryNote("guess.md", serializeMemoryNote(draft({ sources: [], state: "verified" })));

    expect(parsed.note?.state).toBe("unverified");
    expect(serializeMemoryNote(draft({ sources: [], state: "verified" }))).toContain("state: unverified");
  });

  it("drops malformed dates and malformed sources but keeps the note", () => {
    const raw = [
      "---",
      "title: 标题",
      "summary: 摘要",
      "state: verified",
      "checked: 去年",
      "sources:",
      "  - 没有冒号",
      "  - session0001:entry0001",
      "---",
      "正文",
    ].join("\n");

    const parsed = parseMemoryNote("messy.md", raw);

    expect(parsed.note).toMatchObject({ checked: null, sources: ["session0001:entry0001"], state: "verified" });
    expect(parsed.diagnostics.length).toBe(2);
  });

  it("skips a note whose state or scope is outside the closed set", () => {
    expect(parseMemoryNote("bad-state.md", "---\ntitle: t\nsummary: s\nstate: maybe\n---\n").note).toBeNull();
    expect(parseMemoryNote("bad-scope.md", "---\ntitle: t\nsummary: s\nscope: project\n---\n").note).toBeNull();
  });

  it("converges an over-long summary and body on the way in and says so", () => {
    const longSummary = "预".repeat(MEMORY_SUMMARY_MAX + 40);
    const longBody = "正".repeat(MEMORY_BODY_MAX + 40);
    const raw = [
      "---",
      "title: 标题",
      `summary: ${longSummary}`,
      "sources:",
      "  - session0001:entry0001",
      "---",
      longBody,
    ].join("\n");

    const parsed = parseMemoryNote("long.md", raw);

    expect(Array.from(parsed.note!.summary)).toHaveLength(MEMORY_SUMMARY_MAX);
    expect(Array.from(parsed.note!.body)).toHaveLength(MEMORY_BODY_MAX);
    expect(parsed.diagnostics).toEqual([
      `long.md: summary truncated to ${MEMORY_SUMMARY_MAX} characters`,
      `long.md: body truncated to ${MEMORY_BODY_MAX} characters`,
    ]);
    expect(renderMemoryDigestLine(parsed.note!).length).toBeLessThan(MEMORY_SUMMARY_MAX * 4);
  });
});

describe("structural limits", () => {
  it("keeps a summary at one line and clamps it to 120 characters", () => {
    const long = "你看".repeat(100);
    const clamped = clampMemorySummary(`第一行\n${long}`);

    expect(Array.from(clamped).length).toBe(MEMORY_SUMMARY_MAX);
    expect(clamped.endsWith("…")).toBe(true);
    expect(clamped).not.toContain("\n");
    expect(clampMemorySummary("短摘要")).toBe("短摘要");
  });

  it("clamps the body to 2000 characters on write", () => {
    const parsed = parseMemoryNote("long.md", serializeMemoryNote(draft({ body: "字".repeat(2500) })));

    expect(Array.from(parsed.note!.body).length).toBe(MEMORY_BODY_MAX);
  });

  it("clamps oversize summary and body coming through serialization", () => {
    const serialized = serializeMemoryNote(draft({ summary: "你".repeat(300), body: "文".repeat(3000) }));
    const parsed = parseMemoryNote("huge.md", serialized);

    expect(Array.from(parsed.note!.summary).length).toBe(MEMORY_SUMMARY_MAX);
    expect(Array.from(parsed.note!.body).length).toBe(MEMORY_BODY_MAX);
    expect(clampMemoryBody("  正文  ")).toBe("正文");
  });
});

describe("memory note scope", () => {
  it("keeps user and machine notes in every working directory", () => {
    expect(isMemoryNoteVisibleInScope("user", "/work/a")).toBe(true);
    expect(isMemoryNoteVisibleInScope("machine", "/work/a")).toBe(true);
    expect(isMemoryNoteVisibleInScope("machine", "/work/b")).toBe(true);
  });

  it("keeps cwd notes only in their own working directory", () => {
    expect(isMemoryNoteVisibleInScope("cwd:/work/a", "/work/a")).toBe(true);
    expect(isMemoryNoteVisibleInScope("cwd:/work/a", "/work/b")).toBe(false);
    expect(isMemoryNoteVisibleInScope("cwd:/work/a", "/work/a/nested")).toBe(false);
  });
});

describe("memory digest", () => {
  it("renders one line per note as title, summary, scope and checked date", () => {
    expect(renderMemoryDigestLine(note({ file: "a.md", title: "内存是唯一瓶颈" }))).toBe(
      "- 内存是唯一瓶颈 — 摘要 (machine, 2026-12-06)",
    );
  });

  it("shows an unverified note as pending verification", () => {
    const line = renderMemoryDigestLine(note({ file: "a.md", state: "unverified", checked: null }));

    expect(line).toContain("unchecked");
    expect(line).not.toContain("2026");
  });

  it("orders pinned notes first, then newer checked dates, then file names", () => {
    const ordered = orderMemoryNotesForDigest([
      note({ file: "b.md", checked: "2026-01-01" }),
      note({ file: "c.md", checked: "2026-05-05" }),
      note({ file: "a.md", checked: "2026-05-05" }),
      note({ file: "pinned.md", checked: "2025-01-01", pinned: true }),
      note({ file: "never.md", checked: null, state: "unverified" }),
    ]).map((entry) => entry.file);

    expect(ordered).toEqual(["pinned.md", "a.md", "c.md", "b.md", "never.md"]);
  });

  it("drops archived notes and notes scoped to another working directory", () => {
    const digest = renderMemoryDigest({
      cwd: "/work/a",
      notes: [
        note({ file: "kept.md", title: "留下" }),
        note({ file: "_archive/old.md", title: "归档" }),
        note({ file: "other.md", title: "别的项目", scope: "cwd:/work/b" }),
        note({ file: "here.md", title: "这个项目", scope: "cwd:/work/a" }),
      ],
    });

    expect(digest.text).toContain("留下");
    expect(digest.text).toContain("这个项目");
    expect(digest.text).not.toContain("归档");
    expect(digest.text).not.toContain("别的项目");
    expect(digest.omitted).toBe(0);
  });

  it("is empty when no note is visible", () => {
    expect(renderMemoryDigest({ cwd: "/work/a", notes: [] })).toEqual({ text: "", lines: [], omitted: 0 });
  });

  it("truncates at the budget and says how many notes were left out", () => {
    const notes = Array.from({ length: 400 }, (_, index) =>
      note({ file: `note-${String(index).padStart(3, "0")}.md`, title: "标题".repeat(15) }),
    );

    const digest = renderMemoryDigest({ cwd: "/work/a", notes });

    expect(digest.text.length).toBeLessThanOrEqual(MEMORY_DIGEST_BUDGET);
    expect(digest.omitted).toBeGreaterThan(0);
    expect(digest.text.endsWith(`Notes not listed: ${digest.omitted}`)).toBe(true);
    expect(digest.lines).toHaveLength(notes.length - digest.omitted);
  });

  it("keeps every note when the budget is not reached", () => {
    const digest = renderMemoryDigest({
      cwd: "/work/a",
      notes: [note({ file: "a.md" }), note({ file: "b.md" })],
    });

    expect(digest.omitted).toBe(0);
    expect(digest.text.split("\n")).toHaveLength(2);
  });
});

describe("memory injection block", () => {
  it("puts the guidance before the digest heading and the digest lines", () => {
    const digest = renderMemoryDigest({ cwd: "/work/a", notes: [note({ file: "a.md", title: "内存是唯一瓶颈" })] });
    const block = renderMemoryInjectionBlock(digest, NOTES_DIR);

    expect(block.startsWith("<memory>\n")).toBe(true);
    expect(block.endsWith("</memory>")).toBe(true);
    expect(block).toContain(renderMemoryNoteGuidance(NOTES_DIR));
    expect(block.indexOf(NOTES_DIR)).toBeLessThan(block.indexOf(MEMORY_DIGEST_HEADING));
    expect(block.indexOf(MEMORY_DIGEST_HEADING)).toBeLessThan(block.indexOf("内存是唯一瓶颈"));
  });

  it("names the notes directory and the note format instead of asking for an index", () => {
    const guidance = renderMemoryNoteGuidance(NOTES_DIR);

    expect(guidance).toContain(NOTES_DIR);
    expect(guidance).toContain("summary");
    expect(guidance).toContain("sources");
    expect(guidance).toContain("unverified");
    expect(guidance).not.toContain("INDEX.md");
    expect(guidance).not.toContain("index");
    expect(guidance).not.toContain("§");
  });

  it("falls back to the empty state when there are no notes to show", () => {
    const block = renderMemoryInjectionBlock({ text: "", lines: [], omitted: 0 }, NOTES_DIR);

    expect(block).toContain(renderMemoryEmptyState());
    expect(block).not.toContain(MEMORY_DIGEST_HEADING);
  });
});

describe("memory notes migration plan", () => {
  const INDEX_RAW = [
    "# 记忆索引",
    "",
    "## 分类目录",
    "- agent-notes.md — Agent 笔记（自旧 MEMORY.md 迁移）",
    "- /home/alone/.pi-work/memory/user-profile.md — 用户资料（自旧 USER.md 迁移）",
  ].join("\n");

  it("turns every index line into a note summary and keeps the old body", () => {
    const plan = planMemoryNotesMigration({
      indexRaw: INDEX_RAW,
      memoryRaw: null,
      userRaw: null,
      detailFiles: { "agent-notes.md": "喜欢简洁的回答", "user-profile.md": "用户名是 alone" },
      existingNotes: [],
    })!;

    const notes = plan.writes.map((write) => parseMemoryNote(write.file, write.content).note!);
    expect(notes.map((entry) => entry.file)).toEqual(["agent-notes.md", "user-profile.md"]);
    expect(notes[0]).toMatchObject({
      summary: "Agent 笔记（自旧 MEMORY.md 迁移）",
      body: "喜欢简洁的回答",
      state: "unverified",
    });
    expect(notes[1].summary).toBe("用户资料（自旧 USER.md 迁移）");
    expect(plan.archives).toEqual([
      { from: "agent-notes.md", to: "agent-notes.md.bak" },
      { from: "user-profile.md", to: "user-profile.md.bak" },
      { from: "INDEX.md", to: "INDEX.md.bak" },
    ]);
  });

  it("turns legacy MEMORY.md and USER.md entries into one note each", () => {
    const plan = planMemoryNotesMigration({
      indexRaw: null,
      memoryRaw: ["喜欢简洁的回答", "§", "项目部署在 WSL2"].join("\n"),
      userRaw: "用户名是 alone",
      detailFiles: {},
      existingNotes: [],
    })!;

    const notes = plan.writes.map((write) => parseMemoryNote(write.file, write.content).note!);
    expect(notes.map((entry) => entry.file)).toEqual(["memory-legacy-1.md", "memory-legacy-2.md", "user-legacy-1.md"]);
    expect(notes[0]).toMatchObject({ title: "喜欢简洁的回答", scope: "machine", body: "喜欢简洁的回答" });
    expect(notes[2]).toMatchObject({ title: "用户名是 alone", scope: "user", body: "用户名是 alone" });
    expect(plan.archives).toEqual([
      { from: "MEMORY.md", to: "MEMORY.md.bak" },
      { from: "USER.md", to: "USER.md.bak" },
    ]);
  });

  it("never overwrites a note that already exists", () => {
    const plan = planMemoryNotesMigration({
      indexRaw: INDEX_RAW,
      memoryRaw: null,
      userRaw: null,
      detailFiles: {},
      existingNotes: ["agent-notes.md"],
    })!;

    expect(plan.writes.map((write) => write.file)).toEqual(["user-profile.md"]);
  });

  it("plans nothing when there is nothing left to migrate", () => {
    expect(
      planMemoryNotesMigration({
        indexRaw: null,
        memoryRaw: null,
        userRaw: null,
        detailFiles: {},
        existingNotes: [],
      }),
    ).toBeNull();
  });
});
