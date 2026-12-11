import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/client/memory-io", () => ({
  MemoryDisabledError: class MemoryDisabledError extends Error {},
  MemoryConflictError: class MemoryConflictError extends Error {
    content: string;
    mtime: string;
    constructor(content: string, mtime: string) {
      super("conflict");
      this.content = content;
      this.mtime = mtime;
    }
  },
  fetchMemoryNotes: vi.fn(),
  fetchMemoryNote: vi.fn(),
  saveMemoryNote: vi.fn(),
  createMemoryNote: vi.fn(),
  deleteMemoryNote: vi.fn(),
}));

import { setMainViewLeaveConfirm } from "@/lib/client/main-view-leave";
import {
  createMemoryNote,
  deleteMemoryNote as deleteMemoryNoteRequest,
  fetchMemoryNote,
  fetchMemoryNotes,
  MemoryDisabledError,
  saveMemoryNote as saveMemoryNoteRequest,
} from "@/lib/client/memory-io";
import {
  countMemoryUnsavedChanges,
  deleteMemoryNote,
  discardMemoryDraft,
  isMemoryDirty,
  memoryPanel,
  memorySelectedNote,
  memoryVisibleNotes,
  patchMemoryDraft,
  reloadMemoryNoteContent,
  saveMemoryDraft,
  saveMemoryNote,
  selectMemoryNote,
  setMemoryArchivedView,
  setMemoryDraftFile,
  setMemoryQuery,
  setMemoryScopeFilter,
  setMemoryStateFilter,
  startMemoryNoteDraft,
} from "@/lib/client/memory-panel";
import type { MemoryNoteDraft } from "@/lib/shared/memory-note";
import type { MemoryNoteRow, MemoryNotesResponse } from "@/lib/shared/memory-view";

const ACTIVE: MemoryNoteRow[] = [
  {
    file: "memory-budget.md",
    title: "内存是唯一瓶颈",
    summary: "8G 内存，重活先看内存",
    scope: "machine",
    state: "verified",
    checked: "2026-12-06",
    pinned: false,
    archived: false,
  },
  {
    file: "user-pref.md",
    title: "提交信息用中文",
    summary: "不写英文 subject",
    scope: "user",
    state: "verified",
    checked: null,
    pinned: false,
    archived: false,
  },
  {
    file: "cwd-notes.md",
    title: "项目用 pnpm",
    summary: "装包只走 pnpm",
    scope: "cwd:/home/xyl/pi-work",
    state: "unverified",
    checked: null,
    pinned: false,
    archived: false,
  },
];

const ARCHIVED: MemoryNoteRow[] = [
  {
    file: "old.md",
    title: "旧结论",
    summary: "已经推翻",
    scope: "machine",
    state: "refuted",
    checked: "2025-01-01",
    pinned: false,
    archived: true,
  },
];

const DRAFT: MemoryNoteDraft = {
  title: "内存是唯一瓶颈",
  summary: "8G 内存，重活先看内存",
  scope: "machine",
  state: "verified",
  checked: "2026-12-06",
  sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
  pinned: false,
  body: "本机只有 8G 内存。",
};

function listing(notes: MemoryNoteRow[] = ACTIVE, archived: MemoryNoteRow[] = ARCHIVED): MemoryNotesResponse {
  return {
    notes,
    archived,
    digest: { lines: ["- 内存是唯一瓶颈 — 8G 内存，重活先看内存（machine，2026-12-06）"], omitted: 0 },
    diagnostics: [],
  };
}

function detail(overrides: Partial<MemoryNoteDraft> = {}, archived = false) {
  const draft = { ...DRAFT, ...overrides };
  return {
    note: { ...ACTIVE[0], title: draft.title, archived },
    draft,
    sources: [{ raw: draft.sources[0] ?? "", sessionId: "s1", entryId: "e1", resolvable: false }].filter(
      (source) => source.raw !== "",
    ),
    mtime: "2026-12-06T00:00:00.000Z",
  };
}

beforeEach(() => {
  vi.mocked(fetchMemoryNotes).mockReset();
  vi.mocked(fetchMemoryNote).mockReset();
  vi.mocked(saveMemoryNoteRequest).mockReset();
  vi.mocked(createMemoryNote).mockReset();
  vi.mocked(deleteMemoryNoteRequest).mockReset();
  vi.mocked(fetchMemoryNotes).mockResolvedValue(listing());
  vi.mocked(fetchMemoryNote).mockResolvedValue(detail());
  vi.mocked(saveMemoryNoteRequest).mockResolvedValue({ mtime: "2026-12-07T00:00:00.000Z" });
  vi.mocked(createMemoryNote).mockResolvedValue({ created: true, mtime: "2026-12-07T00:00:00.000Z" });
  vi.mocked(deleteMemoryNoteRequest).mockResolvedValue({ deleted: true });
  memoryPanel.release();
});

afterEach(() => {
  memoryPanel.release();
  setMainViewLeaveConfirm(null);
});

async function openList(): Promise<void> {
  memoryPanel.open();
  await vi.waitFor(() => expect(memoryPanel.get().loaded).toBe(true));
}

async function openNote(file = "memory-budget.md", archived = false): Promise<void> {
  await openList();
  selectMemoryNote(file, { archived });
  await vi.waitFor(() => expect(memoryPanel.get().draft).not.toBeNull());
}

describe("loading the memory view", () => {
  it("reads notes, the archived notes and the digest the next session would get", async () => {
    await openList();

    const state = memoryPanel.get();
    expect(fetchMemoryNotes).toHaveBeenCalledTimes(1);
    expect(state.disabled).toBe(false);
    expect(memoryVisibleNotes(state).map((note) => note.file)).toEqual([
      "memory-budget.md",
      "user-pref.md",
      "cwd-notes.md",
    ]);
    expect(state.digest.lines).toHaveLength(1);
  });

  it("turns into the disabled state when the api answers 404", async () => {
    vi.mocked(fetchMemoryNotes).mockRejectedValue(new MemoryDisabledError());
    await openList();

    const state = memoryPanel.get();
    expect(state.disabled).toBe(true);
    expect(state.loadError).toBeNull();
    expect(memoryVisibleNotes(state)).toEqual([]);
  });
});

describe("filtering the note list", () => {
  it("narrows by scope, by state and by query", async () => {
    await openList();

    setMemoryScopeFilter("user");
    expect(memoryVisibleNotes(memoryPanel.get()).map((note) => note.file)).toEqual(["user-pref.md"]);

    setMemoryScopeFilter("all");
    setMemoryStateFilter("unverified");
    expect(memoryVisibleNotes(memoryPanel.get()).map((note) => note.file)).toEqual(["cwd-notes.md"]);

    setMemoryStateFilter("all");
    setMemoryQuery("pnpm");
    expect(memoryVisibleNotes(memoryPanel.get()).map((note) => note.file)).toEqual(["cwd-notes.md"]);
  });

  it("keeps archived notes out of the list until the archive is asked for", async () => {
    await openList();
    expect(memoryVisibleNotes(memoryPanel.get()).map((note) => note.archived)).not.toContain(true);

    setMemoryArchivedView(true);

    const visible = memoryVisibleNotes(memoryPanel.get());
    expect(visible.map((note) => note.file)).toEqual(["old.md"]);
    expect(memoryPanel.get().digest.lines).toHaveLength(1);
  });
});

describe("opening a note", () => {
  it("loads the draft with its sources and nothing dirty yet", async () => {
    await openNote();

    const state = memoryPanel.get();
    expect(state.draft).toEqual(DRAFT);
    expect(state.sources[0]).toMatchObject({ raw: DRAFT.sources[0], resolvable: false });
    expect(isMemoryDirty(state)).toBe(false);
  });

  it("tracks a frontmatter edit and a body edit as unsaved work", async () => {
    await openNote();
    patchMemoryDraft({ summary: "内存只有 8G" });
    expect(isMemoryDirty(memoryPanel.get())).toBe(true);
    expect(countMemoryUnsavedChanges(memoryPanel.get())).toBe(1);

    patchMemoryDraft({ summary: DRAFT.summary, body: "另一段正文" });
    expect(isMemoryDirty(memoryPanel.get())).toBe(true);
  });

  it("saves the draft against the mtime it was opened with and refreshes the list", async () => {
    await openNote();
    patchMemoryDraft({ body: "改过的正文" });

    await saveMemoryNote();

    expect(saveMemoryNoteRequest).toHaveBeenCalledWith(
      "memory-budget.md",
      { ...DRAFT, body: "改过的正文" },
      {
        openedMtime: "2026-12-06T00:00:00.000Z",
        force: undefined,
      },
    );
    const state = memoryPanel.get();
    expect(state.draft?.body).toBe("改过的正文");
    expect(state.baseline?.body).toBe("改过的正文");
    expect(state.openedMtime).toBe("2026-12-07T00:00:00.000Z");
    expect(isMemoryDirty(state)).toBe(false);
  });

  it("does not save an untouched note", async () => {
    await openNote();
    await saveMemoryNote();
    expect(saveMemoryNoteRequest).not.toHaveBeenCalled();
  });

  it("keeps an archived note read-only", async () => {
    await openNote("old.md", true);

    const state = memoryPanel.get();
    expect(state.selectedArchived).toBe(true);
    expect(memorySelectedNote(state)?.archived).toBe(true);
    patchMemoryDraft({ body: "想改它" });
    await saveMemoryNote();
    expect(saveMemoryNoteRequest).not.toHaveBeenCalled();
  });

  it("re-reads the open note without asking to leave", async () => {
    await openNote();
    patchMemoryDraft({ body: "改过的正文" });
    const confirm = vi.fn(async () => false);
    setMainViewLeaveConfirm(confirm);

    reloadMemoryNoteContent();
    await vi.waitFor(() => expect(memoryPanel.get().detailLoading).toBe(false));

    expect(confirm).not.toHaveBeenCalled();
    expect(memoryPanel.get().baseline).toEqual(DRAFT);
  });
});

describe("creating a note", () => {
  it("opens an empty draft and reports the file name it would save to", async () => {
    await openList();
    await startMemoryNoteDraft();

    const state = memoryPanel.get();
    expect(state.creating).toBe(true);
    expect(state.selectedFile).toBeNull();
    expect(state.draft).toMatchObject({ title: "", scope: "machine", state: "unverified", sources: [] });
    expect(isMemoryDirty(state)).toBe(false);
  });

  it("creates the note, refreshes the list and opens it", async () => {
    await openList();
    await startMemoryNoteDraft();
    setMemoryDraftFile("fresh-notes");
    patchMemoryDraft({ title: "新结论", summary: "先说清楚" });
    vi.mocked(fetchMemoryNotes).mockResolvedValue(
      listing([{ ...ACTIVE[0], file: "fresh-notes.md", title: "新结论" }, ...ACTIVE]),
    );
    vi.mocked(fetchMemoryNote).mockResolvedValue(detail({ title: "新结论", summary: "先说清楚" }));

    await saveMemoryDraft();

    expect(createMemoryNote).toHaveBeenCalledWith("fresh-notes.md", {
      ...DRAFT,
      title: "新结论",
      summary: "先说清楚",
      checked: null,
      sources: [],
      body: "",
      state: "unverified",
    });
    const state = memoryPanel.get();
    expect(state.creating).toBe(false);
    expect(state.selectedFile).toBe("fresh-notes.md");
    expect(memoryVisibleNotes(state).map((note) => note.file)).toContain("fresh-notes.md");
  });

  it("keeps the draft when the file name is not a plain markdown name", async () => {
    await openList();
    await startMemoryNoteDraft();
    setMemoryDraftFile("a/b.md");

    await saveMemoryDraft();

    expect(createMemoryNote).not.toHaveBeenCalled();
    expect(createMemoryNote).not.toHaveBeenCalled();
    expect(memoryPanel.get().creating).toBe(true);
    expect(memoryPanel.get().creatingFile).toBe("a/b.md");
  });

  it("discards a filled draft", async () => {
    await openList();
    await startMemoryNoteDraft();
    patchMemoryDraft({ title: "临时" });

    discardMemoryDraft();

    const state = memoryPanel.get();
    expect(state.creating).toBe(false);
    expect(state.creatingFile).toBe("");
    expect(state.draft).toBeNull();
  });
});

describe("deleting a note", () => {
  it("deletes the note and clears the selection", async () => {
    await openNote();

    await deleteMemoryNote("memory-budget.md");

    expect(deleteMemoryNoteRequest).toHaveBeenCalledWith("memory-budget.md");
    const state = memoryPanel.get();
    expect(state.selectedFile).toBeNull();
    expect(state.draft).toBeNull();
    expect(state.deleting).toBe(false);
  });

  it("asks to leave before deleting the open note with unsaved changes", async () => {
    await openNote();
    patchMemoryDraft({ body: "还没保存" });
    setMainViewLeaveConfirm(async () => false);

    await deleteMemoryNote("memory-budget.md");

    expect(deleteMemoryNoteRequest).not.toHaveBeenCalled();
    expect(memoryPanel.get().selectedFile).toBe("memory-budget.md");
  });

  it("surfaces a delete failure without clearing the selection", async () => {
    await openNote();
    vi.mocked(deleteMemoryNoteRequest).mockRejectedValue(new Error("boom"));

    await deleteMemoryNote("memory-budget.md");

    const state = memoryPanel.get();
    expect(state.deleteError).toBe("boom");
    expect(state.selectedFile).toBe("memory-budget.md");
  });
});
