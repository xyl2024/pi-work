import { describe, expect, it } from "vitest";
import { memoryNoteFileName, type MemoryNote, type MemoryNoteDraft } from "@/lib/shared/memory-note";
import {
  filterMemoryNotes,
  memoryNoteDraftOf,
  memoryNoteRowFrom,
  memoryScopeChoices,
  memorySourceRefs,
  parseMemoryNoteDraft,
  parseMemorySource,
  sameMemoryDraft,
} from "@/lib/shared/memory-view";

function note(overrides: Partial<MemoryNote> = {}): MemoryNote {
  return {
    file: "memory-budget.md",
    title: "内存是唯一瓶颈",
    summary: "8G 内存，重活先看内存",
    scope: "machine",
    state: "verified",
    checked: "2026-12-06",
    sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
    pinned: false,
    body: "本机只有 8G 内存。",
    ...overrides,
  };
}

function row(overrides: Partial<MemoryNote> = {}, archived = false) {
  return memoryNoteRowFrom(note(overrides), archived);
}

describe("parsing a memory note source", () => {
  it("splits a session id from an entry id", () => {
    expect(parseMemorySource("01a24ab9-0000-7000-8000-000000000000:7fbad798")).toEqual({
      sessionId: "01a24ab9-0000-7000-8000-000000000000",
      entryId: "7fbad798",
    });
  });

  it("rejects anything that is not exactly one session id and one entry id", () => {
    for (const raw of ["", "7fbad798", "a:b:c", " :7fbad798", "01a24ab9:", "a b:c"]) {
      expect(parseMemorySource(raw)).toBeNull();
    }
  });
});

describe("turning a parsed note into a list row", () => {
  it("keeps the fields the list and the editor need", () => {
    expect(row({ pinned: true }, true)).toEqual({
      file: "memory-budget.md",
      title: "内存是唯一瓶颈",
      summary: "8G 内存，重活先看内存",
      scope: "machine",
      state: "verified",
      checked: "2026-12-06",
      pinned: true,
      archived: true,
    });
  });

  it("drops the file name when building an editable draft", () => {
    expect(memoryNoteDraftOf(note())).toEqual({
      title: "内存是唯一瓶颈",
      summary: "8G 内存，重活先看内存",
      scope: "machine",
      state: "verified",
      checked: "2026-12-06",
      sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
      pinned: false,
      body: "本机只有 8G 内存。",
    });
  });
});

describe("comparing a draft with its baseline", () => {
  const baseline: MemoryNoteDraft = memoryNoteDraftOf(note());

  it("treats an untouched copy as the same draft", () => {
    expect(sameMemoryDraft(memoryNoteDraftOf(note()), baseline)).toBe(true);
  });

  it("notices any changed frontmatter field or body", () => {
    for (const patch of [
      { title: "另一个标题" },
      { summary: "另一个摘要" },
      { scope: "user" },
      { state: "unverified" as const },
      { checked: "2026-12-07" },
      { checked: null },
      { sources: [] },
      { pinned: true },
      { body: "另一段正文" },
    ]) {
      expect(sameMemoryDraft({ ...baseline, ...patch }, baseline)).toBe(false);
    }
  });
});

describe("filtering the note list", () => {
  const notes = [
    row(),
    row({ file: "user-pref.md", title: "提交信息用中文", summary: "不写英文 subject", scope: "user", checked: null }, false),
    row(
      {
        file: "cwd-notes.md",
        title: "项目用 pnpm",
        summary: "装包只走 pnpm",
        scope: "cwd:/home/xyl/pi-work",
        state: "unverified",
      },
      false,
    ),
    row({ file: "old.md", title: "旧结论", state: "refuted" }, true),
  ];

  it("shows active notes only until the archive is asked for", () => {
    const visible = filterMemoryNotes(notes, { scope: "all", state: "all", archived: false, query: "" });
    expect(visible.map((note) => note.file)).toEqual(["memory-budget.md", "user-pref.md", "cwd-notes.md"]);
    const archived = filterMemoryNotes(notes, { scope: "all", state: "all", archived: true, query: "" });
    expect(archived.map((note) => note.file)).toEqual(["old.md"]);
  });

  it("filters by scope and by state together", () => {
    expect(
      filterMemoryNotes(notes, { scope: "user", state: "all", archived: false, query: "" }).map(
        (note) => note.file,
      ),
    ).toEqual(["user-pref.md"]);
    expect(
      filterMemoryNotes(notes, { scope: "all", state: "unverified", archived: false, query: "" }).map(
        (note) => note.file,
      ),
    ).toEqual(["cwd-notes.md"]);
    expect(
      filterMemoryNotes(notes, { scope: "cwd:/home/xyl/pi-work", state: "unverified", archived: false, query: "" }),
    ).toHaveLength(1);
  });

  it("searches title, summary and file name", () => {
    expect(
      filterMemoryNotes(notes, { scope: "all", state: "all", archived: false, query: "内存" }).map(
        (note) => note.file,
      ),
    ).toEqual(["memory-budget.md"]);
    expect(
      filterMemoryNotes(notes, { scope: "all", state: "all", archived: false, query: "PNPM" }).map(
        (note) => note.file,
      ),
    ).toEqual(["cwd-notes.md"]);
  });
});

describe("collecting the scope choices of a note list", () => {
  it("puts the two global scopes first and the project scopes after them", () => {
    expect(
      memoryScopeChoices([
        row({ file: "b.md", scope: "cwd:/home/xyl/b" }),
        row({ file: "c.md", scope: "machine" }),
        row({ file: "a.md", scope: "cwd:/home/xyl/a" }),
        row({ file: "d.md", scope: "user" }),
        row({ file: "e.md", scope: "machine" }),
      ]),
    ).toEqual(["user", "machine", "cwd:/home/xyl/a", "cwd:/home/xyl/b"]);
  });
});

describe("resolving the sources of a note", () => {
  it("marks a source as resolvable only when its session is known", () => {
    const known = new Set(["01a24ab9-0000-7000-8000-000000000000"]);
    expect(
      memorySourceRefs(
        ["01a24ab9-0000-7000-8000-000000000000:7fbad798", "gone-session:7fbad798"],
        (sessionId) => known.has(sessionId),
      ),
    ).toEqual([
      {
        raw: "01a24ab9-0000-7000-8000-000000000000:7fbad798",
        sessionId: "01a24ab9-0000-7000-8000-000000000000",
        entryId: "7fbad798",
        resolvable: true,
      },
      {
        raw: "gone-session:7fbad798",
        sessionId: "gone-session",
        entryId: "7fbad798",
        resolvable: false,
      },
    ]);
  });

  it("drops sources that are not a session id and an entry id", () => {
    expect(memorySourceRefs(["7fbad798"], () => true)).toEqual([]);
  });
});

describe("reading a draft off the wire", () => {
  it("keeps a complete draft", () => {
    expect(parseMemoryNoteDraft(memoryNoteDraftOf(note()))).toEqual(memoryNoteDraftOf(note()));
  });

  it("refuses a payload that is missing a field or carries the wrong type", () => {
    const draft = memoryNoteDraftOf(note()) as unknown as Record<string, unknown>;
    for (const value of [null, "draft", {}, { ...draft, sources: "a:b" }, { ...draft, pinned: "yes" }]) {
      expect(parseMemoryNoteDraft(value)).toBeNull();
    }
    expect(parseMemoryNoteDraft({ ...draft, checked: null })).not.toBeNull();
    expect(parseMemoryNoteDraft({ ...draft, checked: undefined })).toMatchObject({ checked: null });
  });
});

describe("turning a typed name into a note file name", () => {
  it("adds the markdown suffix and refuses anything with a path in it", () => {
    expect(memoryNoteFileName(" memory-budget ")).toBe("memory-budget.md");
    expect(memoryNoteFileName("user-pref.md")).toBe("user-pref.md");
    expect(memoryNoteFileName("notes.txt")).toBe("notes.txt.md");
    for (const input of ["", "  ", "a/b.md", "../notes.md", ".hidden.md"]) {
      expect(memoryNoteFileName(input)).toBeNull();
    }
  });
});
