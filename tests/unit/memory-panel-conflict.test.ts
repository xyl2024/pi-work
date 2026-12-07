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

import {
  fetchMemoryNote,
  fetchMemoryNotes,
  MemoryConflictError,
  saveMemoryNote as saveMemoryNoteRequest,
} from "@/lib/client/memory-io";
import {
  memoryPanel,
  patchMemoryDraft,
  resolveMemoryConflict,
  saveMemoryNote,
  selectMemoryNote,
} from "@/lib/client/memory-panel";
import type { MemoryNoteDraft } from "@/lib/shared/memory-note";
import type { MemoryNotesResponse } from "@/lib/shared/memory-view";

const DRAFT: MemoryNoteDraft = {
  title: "内存是唯一瓶颈",
  summary: "8G 内存，重活先看内存",
  scope: "machine",
  state: "verified",
  checked: "2026-12-06",
  sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
  pinned: false,
  body: "打开时的正文",
};

const DISK: MemoryNoteDraft = { ...DRAFT, body: "agent 改过的正文" };

const LISTING: MemoryNotesResponse = {
  notes: [
    {
      file: "memory-budget.md",
      title: DRAFT.title,
      summary: DRAFT.summary,
      scope: DRAFT.scope,
      state: "verified",
      checked: DRAFT.checked,
      pinned: false,
      archived: false,
    },
  ],
  archived: [],
  digest: { lines: [], omitted: 0 },
  diagnostics: [],
};

function detailOf(draft: MemoryNoteDraft, mtime: string) {
  return {
    note: { ...LISTING.notes[0] },
    draft,
    sources: [],
    mtime,
  };
}

beforeEach(() => {
  vi.mocked(fetchMemoryNotes).mockReset();
  vi.mocked(fetchMemoryNote).mockReset();
  vi.mocked(saveMemoryNoteRequest).mockReset();
  vi.mocked(fetchMemoryNotes).mockResolvedValue(LISTING);
  vi.mocked(saveMemoryNoteRequest).mockResolvedValue({ mtime: "2026-12-07T00:00:00.000Z" });
  memoryPanel.release();
});

afterEach(() => {
  memoryPanel.release();
});

async function openWithEdit(body: string): Promise<void> {
  vi.mocked(fetchMemoryNote).mockResolvedValue(detailOf(DRAFT, "2026-12-06T00:00:00.000Z"));
  memoryPanel.open();
  await vi.waitFor(() => expect(memoryPanel.get().loaded).toBe(true));
  selectMemoryNote("memory-budget.md");
  await vi.waitFor(() => expect(memoryPanel.get().draft).not.toBeNull());
  patchMemoryDraft({ body });
}

describe("saving a note the agent changed meanwhile", () => {
  it("surfaces the disk version and keeps my draft", async () => {
    vi.mocked(saveMemoryNoteRequest).mockRejectedValue(new MemoryConflictError("disk", "2026-12-06T12:00:00.000Z"));
    await openWithEdit("我的修改");

    await saveMemoryNote();

    const state = memoryPanel.get();
    expect(state.conflict).toEqual({ diskContent: "disk", diskMtime: "2026-12-06T12:00:00.000Z" });
    expect(state.draft?.body).toBe("我的修改");
    expect(state.saveError).toBeNull();
    expect(state.saving).toBe(false);
    expect(saveMemoryNoteRequest).toHaveBeenCalledWith(
      "memory-budget.md",
      { ...DRAFT, body: "我的修改" },
      { openedMtime: "2026-12-06T00:00:00.000Z", force: undefined },
    );
  });

  it("overwrites with force and clears the conflict", async () => {
    vi.mocked(saveMemoryNoteRequest)
      .mockRejectedValueOnce(new MemoryConflictError("disk", "2026-12-06T12:00:00.000Z"))
      .mockResolvedValue({ mtime: "2026-12-07T00:00:00.000Z" });
    await openWithEdit("我的修改");
    await saveMemoryNote();

    resolveMemoryConflict("overwrite");
    await vi.waitFor(() => expect(memoryPanel.get().conflict).toBeNull());

    const state = memoryPanel.get();
    expect(state.baseline?.body).toBe("我的修改");
    expect(state.saving).toBe(false);
    expect(state.openedMtime).toBe("2026-12-07T00:00:00.000Z");
    const forced = vi.mocked(saveMemoryNoteRequest).mock.calls.at(-1);
    expect(forced?.[1].body).toBe("我的修改");
    expect(forced?.[2]).toEqual({ force: true });
  });

  it("discarding my changes re-reads the disk version", async () => {
    vi.mocked(saveMemoryNoteRequest).mockRejectedValue(new MemoryConflictError("disk", "2026-12-06T12:00:00.000Z"));
    await openWithEdit("我的修改");
    await saveMemoryNote();
    vi.mocked(fetchMemoryNote).mockResolvedValue(detailOf(DISK, "2026-12-06T12:00:00.000Z"));

    resolveMemoryConflict("discard");
    await vi.waitFor(() => expect(memoryPanel.get().draft?.body).toBe("agent 改过的正文"));

    const state = memoryPanel.get();
    expect(state.baseline?.body).toBe("agent 改过的正文");
    expect(state.openedMtime).toBe("2026-12-06T12:00:00.000Z");
    expect(state.conflict).toBeNull();
  });

  it("refreshes the opened mtime after a save so a later agent change still conflicts", async () => {
    await openWithEdit("我的修改");
    await saveMemoryNote();
    expect(memoryPanel.get().openedMtime).toBe("2026-12-07T00:00:00.000Z");

    vi.mocked(saveMemoryNoteRequest).mockRejectedValue(new MemoryConflictError("disk", "2026-12-07T12:00:00.000Z"));
    patchMemoryDraft({ body: "我的第二轮修改" });
    await saveMemoryNote();

    expect(memoryPanel.get().conflict).toEqual({
      diskContent: "disk",
      diskMtime: "2026-12-07T12:00:00.000Z",
    });
    expect(vi.mocked(saveMemoryNoteRequest).mock.calls.at(-1)?.[2]).toEqual({
      openedMtime: "2026-12-07T00:00:00.000Z",
      force: undefined,
    });
  });
});
