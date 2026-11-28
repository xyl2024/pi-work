"use client";

import {
  createPanelViewStore,
  type PanelViewAdapter,
  type PanelViewStore,
} from "./panel-view-store";
import {
  MemoryConflictError,
  createMemoryFile,
  deleteMemoryFile,
  fetchMemoryFile,
  fetchMemoryFiles,
  MemoryDisabledError,
  saveMemoryFile,
} from "./memory-io";
import { errorMessage } from "@/lib/shared/error-message";
import { memoryCategoryFileName, type MemoryFileEntry } from "@/lib/shared/memory-main-view";
import type { MainViewLeaveIntent } from "@/lib/shared/main-view-leave";
import { registerMainViewLeaveGuard, requestMainViewLeave } from "./main-view-leave";

export type MemoryPage = { kind: "browse" };

export interface MemoryViewState {
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  disabled: boolean;
  files: MemoryFileEntry[];
  selectedFile: string | null;
  detailLoading: boolean;
  detailError: string | null;
  content: string;
  baseline: string;
  saving: boolean;
  saveError: string | null;
  createError: string | null;
  creating: boolean;
  draftName: string;
  draftContent: string;
  draftSaving: boolean;
  deleting: boolean;
  deleteError: string | null;
  openedMtime: string | null;
  conflict: { diskContent: string; diskMtime: string } | null;
}

const INITIAL: MemoryViewState = {
  loading: false,
  loaded: false,
  loadError: null,
  disabled: false,
  files: [],
  selectedFile: null,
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
  openedMtime: null,
  conflict: null,
};

const ROOT_PAGE: MemoryPage = { kind: "browse" };

export function isMemoryContentDirty(state: MemoryViewState): boolean {
  return state.selectedFile !== null && state.content !== state.baseline;
}

export function isMemoryDraftDirty(state: MemoryViewState): boolean {
  return state.creating && (state.draftName !== "" || state.draftContent !== "");
}

export function isMemoryDirty(state: MemoryViewState): boolean {
  return isMemoryContentDirty(state) || isMemoryDraftDirty(state);
}

export function countMemoryUnsavedChanges(state: MemoryViewState): number {
  return (isMemoryContentDirty(state) ? 1 : 0) + (isMemoryDraftDirty(state) ? 1 : 0);
}

const EMPTY_DRAFT = { creating: false, draftName: "", draftContent: "", createError: null };

export function discardMemoryChanges(): void {
  const state = memoryPanel.get();
  if (isMemoryDraftDirty(state)) {
    memoryPanel.patch(EMPTY_DRAFT);
    return;
  }
  if (state.content !== state.baseline) {
    memoryPanel.patch({ content: state.baseline, saveError: null });
  }
}

export async function startMemoryCategoryDraft(): Promise<void> {
  if (!(await requestMemoryLeave("new_object"))) return;
  memoryPanel.patch({
    ...EMPTY_DRAFT,
    creating: true,
    selectedFile: null,
    detailLoading: false,
    detailError: null,
    content: "",
    baseline: "",
    saveError: null,
    conflict: null,
  });
}

export function setMemoryDraftName(name: string): void {
  memoryPanel.patch({ draftName: name });
}

export function setMemoryDraftContent(content: string): void {
  memoryPanel.patch({ draftContent: content });
}

export function discardMemoryDraft(): void {
  const state = memoryPanel.get();
  if (!state.creating || state.draftSaving) return;
  memoryPanel.patch(EMPTY_DRAFT);
}

export async function saveMemoryDraft(): Promise<void> {
  const state = memoryPanel.get();
  if (!state.creating || state.draftSaving) return;
  const name = memoryCategoryFileName(state.draftName);
  if (name === null) return;
  memoryPanel.patch({ draftSaving: true, createError: null });
  try {
    await createMemoryFile(name);
    const written = await saveMemoryFile(name, state.draftContent, { force: true });
    const files = await fetchMemoryFiles().catch(() => null);
    memoryPanel.patch({
      ...EMPTY_DRAFT,
      draftSaving: false,
      files: files ?? state.files,
      selectedFile: name,
      detailLoading: false,
      detailError: null,
      content: state.draftContent,
      baseline: state.draftContent,
      openedMtime: written.mtime,
      saveError: null,
      conflict: null,
    });
  } catch (e) {
    memoryPanel.patch({ draftSaving: false, createError: errorMessage(e) });
  }
}

async function openMemoryFile(file: string | null): Promise<boolean> {
  if (!(await requestMemoryLeave("select_object"))) return false;
  if (file === null) {
    memoryPanel.patch({
      ...EMPTY_DRAFT,
      selectedFile: null,
      detailLoading: false,
      detailError: null,
      content: "",
      baseline: "",
      saveError: null,
    });
    return true;
  }
  await loadMemoryFileDetail(file);
  return true;
}

async function loadMemoryFileDetail(file: string): Promise<void> {
  memoryPanel.patch({
    ...EMPTY_DRAFT,
    selectedFile: file,
    detailLoading: true,
    detailError: null,
    content: "",
    baseline: "",
    saveError: null,
    openedMtime: null,
    conflict: null,
  });
  try {
    const detail = await fetchMemoryFile(file);
    if (memoryPanel.get().selectedFile !== file) return;
    memoryPanel.patch({
      detailLoading: false,
      content: detail.content,
      baseline: detail.content,
      openedMtime: detail.mtime,
    });
  } catch (e) {
    if (memoryPanel.get().selectedFile !== file) return;
    memoryPanel.patch({ detailLoading: false, detailError: errorMessage(e) });
  }
}

export function reloadMemoryFileContent(): void {
  const state = memoryPanel.get();
  if (state.selectedFile === null || state.detailLoading) return;
  void loadMemoryFileDetail(state.selectedFile);
}

export function selectMemoryFile(file: string | null): void {
  void openMemoryFile(file);
}

export function reloadMemoryFiles(): void {
  void memoryPanel.reload();
}

export function setMemoryContent(content: string): void {
  memoryPanel.patch({ content });
}

export async function saveMemoryChanges(): Promise<void> {
  const state = memoryPanel.get();
  const file = state.selectedFile;
  if (file === null || state.saving || !isMemoryContentDirty(state)) return;
  memoryPanel.patch({ saving: true, saveError: null });
  try {
    const written = await saveMemoryFile(file, state.content, { openedMtime: state.openedMtime });
    const files = await fetchMemoryFiles().catch(() => null);
    memoryPanel.patch({
      saving: false,
      baseline: state.content,
      openedMtime: written.mtime,
      conflict: null,
      files: files ?? state.files,
    });
  } catch (e) {
    if (e instanceof MemoryConflictError) {
      memoryPanel.patch({
        saving: false,
        saveError: null,
        conflict: { diskContent: e.content, diskMtime: e.mtime },
      });
      return;
    }
    memoryPanel.patch({ saving: false, saveError: errorMessage(e) });
  }
}

export async function createMemoryCategory(name: string): Promise<void> {
  memoryPanel.patch({ createError: null });
  try {
    await createMemoryFile(name);
    const files = await fetchMemoryFiles().catch(() => null);
    memoryPanel.patch({ files: files ?? memoryPanel.get().files });
    await openMemoryFile(name);
  } catch (e) {
    memoryPanel.patch({ createError: errorMessage(e) });
  }
}

export async function deleteMemoryCategory(file: string): Promise<void> {
  const state = memoryPanel.get();
  if (state.deleting) return;
  if (state.selectedFile === file && isMemoryContentDirty(state)) {
    if (!(await requestMemoryLeave("select_object"))) return;
  }
  memoryPanel.patch({ deleting: true, deleteError: null });
  try {
    await deleteMemoryFile(file);
    const files = await fetchMemoryFiles().catch(() => null);
    memoryPanel.patch({
      deleting: false,
      files: files ?? state.files,
      selectedFile: state.selectedFile === file ? null : state.selectedFile,
      content: "",
      baseline: "",
    });
  } catch (e) {
    memoryPanel.patch({ deleting: false, deleteError: errorMessage(e) });
  }
}

export function resolveMemoryConflict(mode: "overwrite" | "discard"): void {
  const state = memoryPanel.get();
  if (state.conflict === null || state.saving) return;
  if (mode === "discard") {
    memoryPanel.patch({
      content: state.conflict.diskContent,
      baseline: state.conflict.diskContent,
      openedMtime: state.conflict.diskMtime,
      conflict: null,
      saveError: null,
    });
    void fetchMemoryFiles()
      .then((files) => memoryPanel.patch({ files }))
      .catch(() => {});
    return;
  }
  memoryPanel.patch({ saving: true, saveError: null });
  void (async () => {
    try {
      const written = await saveMemoryFile(state.selectedFile ?? "", state.content, { force: true });
      const files = await fetchMemoryFiles().catch(() => null);
      memoryPanel.patch({
        saving: false,
        baseline: state.content,
        openedMtime: written.mtime,
        conflict: null,
        files: files ?? state.files,
      });
    } catch (e) {
      memoryPanel.patch({ saving: false, saveError: errorMessage(e) });
    }
  })();
}

function requestMemoryLeave(intent: MainViewLeaveIntent): Promise<boolean> {
  return requestMainViewLeave({ view: "memory", intent });
}

const memoryAdapter: PanelViewAdapter<MemoryViewState, MemoryPage, void, void> = {
  kind: "memory",
  initial: INITIAL,
  rootPage: ROOT_PAGE,
  loadPolicy: "once",
  key: () => "memory",
  release() {},
  async load(_key, { patch, signal }) {
    patch({ loading: true, loaded: false, loadError: null, disabled: false, files: [] });
    try {
      const files = await fetchMemoryFiles(signal);
      patch({ loading: false, loaded: true, files });
    } catch (e) {
      if (e instanceof MemoryDisabledError) {
        patch({ loading: false, loaded: true, disabled: true });
        return;
      }
      patch({ loading: false, loaded: true, loadError: errorMessage(e) });
    }
  },
};

export const memoryPanel: PanelViewStore<MemoryViewState, MemoryPage, void> =
  createPanelViewStore(memoryAdapter);

registerMainViewLeaveGuard("memory", {
  dirty: () => isMemoryDirty(memoryPanel.get()),
  discard: discardMemoryChanges,
});

export function useMemoryPanel() {
  return memoryPanel.useSnapshot();
}
