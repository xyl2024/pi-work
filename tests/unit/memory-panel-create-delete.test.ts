import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/client/memory-io", () => ({
  MemoryDisabledError: class MemoryDisabledError extends Error {},
  fetchMemoryFiles: vi.fn(async () => []),
  fetchMemoryFile: vi.fn(async () => ({ content: "", mtime: "" })),
  saveMemoryFile: vi.fn(async () => ({ mtime: "" })),
  createMemoryFile: vi.fn(),
  deleteMemoryFile: vi.fn(),
}));

import { setMainViewLeaveConfirm } from "@/lib/client/main-view-leave";
import { createMemoryFile, deleteMemoryFile, fetchMemoryFiles, saveMemoryFile } from "@/lib/client/memory-io";
import {
  countMemoryUnsavedChanges,
  createMemoryCategory,
  deleteMemoryCategory,
  discardMemoryDraft,
  isMemoryDirty,
  memoryPanel,
  reloadMemoryFileContent,
  saveMemoryDraft,
  selectMemoryFile,
  setMemoryDraftContent,
  setMemoryDraftName,
  startMemoryCategoryDraft,
} from "@/lib/client/memory-panel";

const created: { file: string }[] = [
  { file: "INDEX.md" },
  { file: "agent-notes.md" },
];

function seedFiles(files: { file: string }[]): void {
  vi.mocked(fetchMemoryFiles).mockResolvedValue(
    files.map((file) => ({ ...file, isIndex: file.file === "INDEX.md", mtime: "", description: "" })),
  );
}

beforeEach(() => {
  vi.mocked(createMemoryFile).mockReset();
  vi.mocked(deleteMemoryFile).mockReset();
  vi.mocked(saveMemoryFile).mockReset();
  vi.mocked(saveMemoryFile).mockResolvedValue({ mtime: "" });
  seedFiles(created);
  memoryPanel.patch({
    loading: false,
    loaded: true,
    loadError: null,
    disabled: false,
    files: created.map((file) => ({ ...file, isIndex: file.file === "INDEX.md", mtime: "", description: "" })),
    selectedFile: "agent-notes.md",
    detailLoading: false,
    detailError: null,
    content: "",
    baseline: "",
    saving: false,
    saveError: null,
    createError: null,
    creating: false,
    draftName: "",
    draftContent: "",
    draftSaving: false,
    deleting: false,
    deleteError: null,
  });
});

describe("creating a category file", () => {
  it("creates the file, refreshes the list and selects it", async () => {
    vi.mocked(createMemoryFile).mockResolvedValue({ created: true });
    seedFiles([...created, { file: "user-notes.md" }]);

    await createMemoryCategory("user-notes.md");

    expect(createMemoryFile).toHaveBeenCalledWith("user-notes.md");
    const state = memoryPanel.get();
    expect(state.files.map((file) => file.file)).toContain("user-notes.md");
    expect(state.selectedFile).toBe("user-notes.md");
    expect(state.createError).toBeNull();
  });

  it("surfaces duplicate names as an input error without changing selection", async () => {
    vi.mocked(createMemoryFile).mockRejectedValue(new Error("Memory file already exists"));

    await createMemoryCategory("agent-notes.md");

    expect(memoryPanel.get().createError).toBe("Memory file already exists");
    expect(memoryPanel.get().selectedFile).toBe("agent-notes.md");
  });
});

describe("deleting a category file", () => {
  it("deletes, refreshes the list and clears the selection", async () => {
    vi.mocked(deleteMemoryFile).mockResolvedValue({ deleted: true });
    seedFiles([{ file: "INDEX.md" }]);
    selectMemoryFile("agent-notes.md");
    await vi.waitFor(() => {
      expect(memoryPanel.get().selectedFile).toBe("agent-notes.md");
    });

    await deleteMemoryCategory("agent-notes.md");

    expect(deleteMemoryFile).toHaveBeenCalledWith("agent-notes.md");
    const state = memoryPanel.get();
    expect(state.files.map((file) => file.file)).toEqual(["INDEX.md"]);
    expect(state.selectedFile).toBeNull();
    expect(state.deleting).toBe(false);
    expect(state.deleteError).toBeNull();
  });

  it("asks for leave confirmation before deleting the selected file with unsaved changes", async () => {
    vi.mocked(deleteMemoryFile).mockResolvedValue({ deleted: true });
    memoryPanel.patch({ content: "我的修改", baseline: "" });
    const confirm = vi.fn(async () => false);
    setMainViewLeaveConfirm(confirm);

    await deleteMemoryCategory("agent-notes.md");

    expect(confirm).toHaveBeenCalled();
    expect(deleteMemoryFile).not.toHaveBeenCalled();
    const state = memoryPanel.get();
    expect(state.selectedFile).toBe("agent-notes.md");
    expect(state.deleting).toBe(false);
    setMainViewLeaveConfirm(null);
  });

  it("deletes the selected dirty file after leave confirmation", async () => {
    vi.mocked(deleteMemoryFile).mockResolvedValue({ deleted: true });
    seedFiles([{ file: "INDEX.md" }]);
    memoryPanel.patch({ content: "我的修改", baseline: "" });
    setMainViewLeaveConfirm(async () => true);

    await deleteMemoryCategory("agent-notes.md");

    expect(deleteMemoryFile).toHaveBeenCalledWith("agent-notes.md");
    expect(memoryPanel.get().selectedFile).toBeNull();
    setMainViewLeaveConfirm(null);
  });

  it("deletes an unselected file without asking for leave confirmation", async () => {
    vi.mocked(deleteMemoryFile).mockResolvedValue({ deleted: true });
    memoryPanel.patch({ content: "我的修改", baseline: "" });
    const confirm = vi.fn(async () => false);
    setMainViewLeaveConfirm(confirm);

    await deleteMemoryCategory("INDEX.md");

    expect(confirm).not.toHaveBeenCalled();
    expect(deleteMemoryFile).toHaveBeenCalledWith("INDEX.md");
    setMainViewLeaveConfirm(null);
  });

  it("surfaces delete failures without clearing the selection", async () => {
    vi.mocked(deleteMemoryFile).mockRejectedValue(new Error("boom"));

    await deleteMemoryCategory("agent-notes.md");

    const state = memoryPanel.get();
    expect(state.deleteError).toBe("boom");
    expect(state.selectedFile).toBe("agent-notes.md");
  });
});

describe("drafting a new category in an empty detail page", () => {
  it("enters the draft page with nothing selected and nothing typed", async () => {
    await startMemoryCategoryDraft();

    const state = memoryPanel.get();
    expect(state.creating).toBe(true);
    expect(state.selectedFile).toBeNull();
    expect(state.draftName).toBe("");
    expect(state.draftContent).toBe("");
    expect(state.createError).toBeNull();
  });

  it("asks to leave a dirty file before opening the draft page", async () => {
    memoryPanel.patch({ content: "我的修改", baseline: "" });
    const confirm = vi.fn(async () => false);
    setMainViewLeaveConfirm(confirm);

    await startMemoryCategoryDraft();

    expect(confirm).toHaveBeenCalled();
    expect(memoryPanel.get().creating).toBe(false);
    expect(memoryPanel.get().selectedFile).toBe("agent-notes.md");
    setMainViewLeaveConfirm(null);
  });

  it("creates the file, writes the draft content and selects it", async () => {
    seedFiles([...created, { file: "user-notes.md" }]);
    setMemoryDraftName("  user-notes ");
    setMemoryDraftContent("# 用户笔记\n");
    memoryPanel.patch({ creating: true, selectedFile: null });

    await saveMemoryDraft();

    expect(createMemoryFile).toHaveBeenCalledWith("user-notes.md");
    expect(saveMemoryFile).toHaveBeenCalledWith("user-notes.md", "# 用户笔记\n", { force: true });
    const state = memoryPanel.get();
    expect(state.creating).toBe(false);
    expect(state.selectedFile).toBe("user-notes.md");
    expect(state.content).toBe("# 用户笔记\n");
    expect(state.baseline).toBe("# 用户笔记\n");
    expect(state.draftName).toBe("");
    expect(state.draftContent).toBe("");
    expect(state.files.map((file) => file.file)).toContain("user-notes.md");
  });

  it("does nothing while the typed name is not a plain md file name", async () => {
    memoryPanel.patch({ creating: true, selectedFile: null });
    setMemoryDraftName("a/b");

    await saveMemoryDraft();

    expect(createMemoryFile).not.toHaveBeenCalled();
    expect(memoryPanel.get().creating).toBe(true);
    expect(memoryPanel.get().selectedFile).toBeNull();
  });

  it("keeps the draft and reports the failure when creating it fails", async () => {
    vi.mocked(createMemoryFile).mockRejectedValue(new Error("Memory file already exists"));
    memoryPanel.patch({ creating: true, selectedFile: null });
    setMemoryDraftName("agent-notes");
    setMemoryDraftContent("内容");

    await saveMemoryDraft();

    const state = memoryPanel.get();
    expect(state.createError).toBe("Memory file already exists");
    expect(state.creating).toBe(true);
    expect(state.draftName).toBe("agent-notes");
    expect(state.draftContent).toBe("内容");
  });

  it("discards the draft without touching the list", () => {
    memoryPanel.patch({ creating: true, selectedFile: null });
    setMemoryDraftName("user-notes");
    setMemoryDraftContent("内容");

    discardMemoryDraft();

    const state = memoryPanel.get();
    expect(state.creating).toBe(false);
    expect(state.draftName).toBe("");
    expect(state.draftContent).toBe("");
    expect(state.selectedFile).toBeNull();
    expect(state.files.map((file) => file.file)).toEqual(created.map((file) => file.file));
  });

  it("counts a filled draft as unsaved work that leaving must confirm", async () => {
    memoryPanel.patch({ creating: true, selectedFile: null });
    setMemoryDraftContent("草稿内容");
    expect(isMemoryDirty(memoryPanel.get())).toBe(true);

    const confirm = vi.fn(async () => false);
    setMainViewLeaveConfirm(confirm);
    selectMemoryFile("INDEX.md");
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(memoryPanel.get().selectedFile).toBeNull();
    setMainViewLeaveConfirm(null);
  });
});

describe("counting unsaved memory work", () => {
  it("reports nothing for a clean file", () => {
    expect(countMemoryUnsavedChanges(memoryPanel.get())).toBe(0);
  });

  it("counts edited content and a filled draft separately", () => {
    memoryPanel.patch({ content: "edited", baseline: "saved" });
    expect(countMemoryUnsavedChanges(memoryPanel.get())).toBe(1);

    memoryPanel.patch({ creating: true, draftName: "notes" });
    expect(countMemoryUnsavedChanges(memoryPanel.get())).toBe(2);
  });
});

describe("reloading the open file", () => {
  it("reads the selected file again without asking to leave", async () => {
    const confirm = vi.fn(async () => false);
    setMainViewLeaveConfirm(confirm);
    memoryPanel.patch({ content: "edited", baseline: "" });
    vi.mocked(fetchMemoryFiles).mockClear();

    reloadMemoryFileContent();
    await vi.waitFor(() => expect(memoryPanel.get().detailLoading).toBe(false));

    expect(confirm).not.toHaveBeenCalled();
    expect(memoryPanel.get().selectedFile).toBe("agent-notes.md");
    setMainViewLeaveConfirm(null);
  });
});
