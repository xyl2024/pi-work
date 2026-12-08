"use client";

import {
  createPanelViewStore,
  type PanelViewAdapter,
  type PanelViewStore,
} from "./panel-view-store";
import {
  MemoryConflictError,
  MemoryDisabledError,
  MemoryDreamBusyError,
  createMemoryNote as createMemoryNoteRequest,
  deleteMemoryNote as deleteMemoryNoteRequest,
  fetchMemoryDreamRun,
  fetchMemoryDreams,
  fetchMemoryNote,
  fetchMemoryNotes,
  saveMemoryNote as saveMemoryNoteRequest,
  startMemoryDream as startMemoryDreamRequest,
} from "./memory-io";
import { errorMessage } from "@/lib/shared/error-message";
import { memoryNoteFileName, type MemoryNoteDraft } from "@/lib/shared/memory-note";
import {
  EMPTY_MEMORY_DIGEST,
  filterMemoryNotes,
  memoryScopeChoices,
  sameMemoryDraft,
  type MemoryDigestBody,
  type MemoryNoteRow,
  type MemoryNoteSourceRef,
} from "@/lib/shared/memory-view";
import type { MainViewLeaveIntent } from "@/lib/shared/main-view-leave";
import type { MemoryDreamRunResponse, MemoryDreamsResponse } from "@/lib/shared/memory-dream";
import { registerMainViewLeaveGuard, requestMainViewLeave } from "./main-view-leave";

export type MemoryPage = { kind: "browse" };

export interface MemoryConflictState {
  diskContent: string;
  diskMtime: string;
}

export const EMPTY_MEMORY_NOTE_DRAFT: MemoryNoteDraft = {
  title: "",
  summary: "",
  scope: "machine",
  state: "unverified",
  checked: null,
  sources: [],
  pinned: false,
  body: "",
};

export interface MemoryViewState {
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  disabled: boolean;
  notes: MemoryNoteRow[];
  archivedNotes: MemoryNoteRow[];
  digest: MemoryDigestBody;
  diagnostics: string[];
  scopeFilter: string;
  stateFilter: string;
  archivedView: boolean;
  query: string;
  selectedFile: string | null;
  selectedArchived: boolean;
  detailLoading: boolean;
  detailError: string | null;
  sources: MemoryNoteSourceRef[];
  draft: MemoryNoteDraft | null;
  baseline: MemoryNoteDraft | null;
  saving: boolean;
  saveError: string | null;
  openedMtime: string | null;
  conflict: MemoryConflictState | null;
  creating: boolean;
  creatingFile: string;
  draftSaving: boolean;
  createError: string | null;
  deleting: boolean;
  deleteError: string | null;
  dreams: MemoryDreamsResponse | null;
  dreamsLoading: boolean;
  dreamsError: string | null;
  startingDream: boolean;
  openDreamRunId: string | null;
  dreamRecord: MemoryDreamRunResponse | null;
  dreamRecordLoading: boolean;
  dreamRecordError: string | null;
}

const CLEARED_DETAIL: Pick<
  MemoryViewState,
  | "selectedFile"
  | "selectedArchived"
  | "detailLoading"
  | "detailError"
  | "sources"
  | "draft"
  | "baseline"
  | "saving"
  | "saveError"
  | "openedMtime"
  | "conflict"
> = {
  selectedFile: null,
  selectedArchived: false,
  detailLoading: false,
  detailError: null,
  sources: [],
  draft: null,
  baseline: null,
  saving: false,
  saveError: null,
  openedMtime: null,
  conflict: null,
};

const EMPTY_DRAFT_STATE = {
  creating: false,
  creatingFile: "",
  draftSaving: false,
  createError: null,
};

const INITIAL: MemoryViewState = {
  loading: false,
  loaded: false,
  loadError: null,
  disabled: false,
  notes: [],
  archivedNotes: [],
  digest: EMPTY_MEMORY_DIGEST,
  diagnostics: [],
  scopeFilter: "all",
  stateFilter: "all",
  archivedView: false,
  query: "",
  ...CLEARED_DETAIL,
  ...EMPTY_DRAFT_STATE,
  deleting: false,
  deleteError: null,
  dreams: null,
  dreamsLoading: false,
  dreamsError: null,
  startingDream: false,
  openDreamRunId: null,
  dreamRecord: null,
  dreamRecordLoading: false,
  dreamRecordError: null,
};

const ROOT_PAGE: MemoryPage = { kind: "browse" };

let memoryCwd: string | null = null;

export function setMemoryCwd(cwd: string | null): void {
  if (memoryCwd === cwd) return;
  memoryCwd = cwd;
  const state = memoryPanel.get();
  if (state.loaded || state.loading) memoryPanel.reload();
}

export function isMemoryContentDirty(state: MemoryViewState): boolean {
  if (state.selectedFile === null || state.draft === null || state.baseline === null) return false;
  return !sameMemoryDraft(state.draft, state.baseline);
}

export function isMemoryDraftDirty(state: MemoryViewState): boolean {
  if (!state.creating) return false;
  if (state.creatingFile.trim() !== "") return true;
  return state.draft !== null && !sameMemoryDraft(state.draft, EMPTY_MEMORY_NOTE_DRAFT);
}

export function isMemoryDirty(state: MemoryViewState): boolean {
  return isMemoryContentDirty(state) || isMemoryDraftDirty(state);
}

export function countMemoryUnsavedChanges(state: MemoryViewState): number {
  return (isMemoryContentDirty(state) ? 1 : 0) + (isMemoryDraftDirty(state) ? 1 : 0);
}

export function memoryVisibleNotes(state: MemoryViewState): MemoryNoteRow[] {
  return filterMemoryNotes(state.archivedView ? state.archivedNotes : state.notes, {
    scope: state.scopeFilter,
    state: state.stateFilter,
    archived: state.archivedView,
    query: state.query,
  });
}

export function memorySelectedNote(state: MemoryViewState): MemoryNoteRow | null {
  if (state.selectedFile === null) return null;
  const pool = state.selectedArchived ? state.archivedNotes : state.notes;
  return pool.find((note) => note.file === state.selectedFile) ?? null;
}

export function memoryScopeOptions(state: MemoryViewState): string[] {
  const discovered = memoryScopeChoices([...state.notes, ...state.archivedNotes]).filter(
    (scope) => scope !== "user" && scope !== "machine",
  );
  const options = ["user", "machine", ...discovered];
  const cwdScope = memoryCwd === null ? null : `cwd:${memoryCwd}`;
  if (cwdScope !== null && !options.includes(cwdScope)) options.push(cwdScope);
  const draftScope = state.draft?.scope;
  if (draftScope !== undefined && !options.includes(draftScope)) options.push(draftScope);
  return options;
}

function memoryListingPatch(data: {
  notes: MemoryNoteRow[];
  archived: MemoryNoteRow[];
  digest: MemoryDigestBody;
  diagnostics: string[];
}): Pick<MemoryViewState, "notes" | "archivedNotes" | "digest" | "diagnostics"> {
  return {
    notes: data.notes,
    archivedNotes: data.archived,
    digest: data.digest,
    diagnostics: data.diagnostics,
  };
}

export function setMemoryQuery(query: string): void {
  memoryPanel.patch({ query });
}

export function setMemoryScopeFilter(scope: string): void {
  memoryPanel.patch({ scopeFilter: scope });
}

export function setMemoryStateFilter(state: string): void {
  memoryPanel.patch({ stateFilter: state });
}

export function setMemoryArchivedView(archived: boolean): void {
  memoryPanel.patch({ archivedView: archived, ...CLEARED_DETAIL });
}

export function discardMemoryChanges(): void {
  const state = memoryPanel.get();
  if (isMemoryDraftDirty(state) || (state.creating && state.draft !== null)) {
    memoryPanel.patch({ ...EMPTY_DRAFT_STATE, ...CLEARED_DETAIL });
    return;
  }
  if (isMemoryContentDirty(state)) {
    memoryPanel.patch({ draft: state.baseline, saveError: null });
  }
}

export async function startMemoryNoteDraft(): Promise<void> {
  if (!(await requestMemoryLeave("new_object"))) return;
  memoryPanel.patch({
    ...CLEARED_DETAIL,
    ...EMPTY_DRAFT_STATE,
    creating: true,
    draft: { ...EMPTY_MEMORY_NOTE_DRAFT, sources: [] },
  });
}

export function setMemoryDraftFile(name: string): void {
  memoryPanel.patch({ creatingFile: name });
}

export function patchMemoryDraft(patch: Partial<MemoryNoteDraft>): void {
  const draft = memoryPanel.get().draft;
  if (draft === null) return;
  memoryPanel.patch({ draft: { ...draft, ...patch } });
}

export function discardMemoryDraft(): void {
  const state = memoryPanel.get();
  if (!state.creating || state.draftSaving) return;
  memoryPanel.patch({ ...EMPTY_DRAFT_STATE, draft: null, createError: null });
}

export async function saveMemoryDraft(): Promise<void> {
  const state = memoryPanel.get();
  const draft = state.draft;
  const file = memoryNoteFileName(state.creatingFile);
  if (!state.creating || draft === null || state.draftSaving || file === null) return;
  memoryPanel.patch({ draftSaving: true, createError: null });
  try {
    const created = await createMemoryNoteRequest(file, draft);
    const data = await fetchMemoryNotes(memoryCwd).catch(() => null);
    memoryPanel.patch({
      ...EMPTY_DRAFT_STATE,
      ...CLEARED_DETAIL,
      ...(data === null ? {} : memoryListingPatch(data)),
      selectedFile: file,
      selectedArchived: false,
      draft,
      baseline: draft,
      openedMtime: created.mtime,
    });
  } catch (e) {
    memoryPanel.patch({ draftSaving: false, createError: errorMessage(e) });
  }
}

async function loadNoteDetail(file: string, archived: boolean): Promise<void> {
  memoryPanel.patch({
    ...CLEARED_DETAIL,
    ...EMPTY_DRAFT_STATE,
    selectedFile: file,
    selectedArchived: archived,
    detailLoading: true,
  });
  try {
    const detail = await fetchMemoryNote(file, { archived });
    if (memoryPanel.get().selectedFile !== file) return;
    memoryPanel.patch({
      detailLoading: false,
      draft: detail.draft,
      baseline: detail.draft,
      sources: detail.sources,
      openedMtime: detail.mtime,
    });
  } catch (e) {
    if (memoryPanel.get().selectedFile !== file) return;
    memoryPanel.patch({ detailLoading: false, detailError: errorMessage(e) });
  }
}

async function openNote(file: string | null, archived: boolean): Promise<void> {
  if (!(await requestMemoryLeave("select_object"))) return;
  if (file === null) {
    memoryPanel.patch({ ...EMPTY_DRAFT_STATE, ...CLEARED_DETAIL });
    return;
  }
  await loadNoteDetail(file, archived);
}

export function selectMemoryNote(file: string | null, options: { archived?: boolean } = {}): void {
  void openNote(file, options.archived === true);
}

export function reloadMemoryNoteContent(): void {
  const state = memoryPanel.get();
  if (state.selectedFile === null || state.detailLoading) return;
  void loadNoteDetail(state.selectedFile, state.selectedArchived);
}

export function reloadMemoryNotes(): void {
  memoryPanel.reload();
}

async function refreshList(): Promise<void> {
  const data = await fetchMemoryNotes(memoryCwd).catch(() => null);
  if (data === null) return;
  memoryPanel.patch(memoryListingPatch(data));
}

export async function saveMemoryNote(): Promise<void> {
  const state = memoryPanel.get();
  const file = state.selectedFile;
  const draft = state.draft;
  if (file === null || draft === null || state.saving || state.selectedArchived) return;
  if (!isMemoryContentDirty(state)) return;
  memoryPanel.patch({ saving: true, saveError: null });
  try {
    const written = await saveMemoryNoteRequest(file, draft, {
      openedMtime: state.openedMtime,
      force: undefined,
    });
    await refreshList();
    memoryPanel.patch({
      saving: false,
      baseline: draft,
      openedMtime: written.mtime,
      conflict: null,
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

export async function deleteMemoryNote(file: string): Promise<void> {
  const state = memoryPanel.get();
  if (state.deleting) return;
  if (state.selectedFile === file && isMemoryContentDirty(state)) {
    if (!(await requestMemoryLeave("select_object"))) return;
  }
  memoryPanel.patch({ deleting: true, deleteError: null });
  try {
    await deleteMemoryNoteRequest(file);
    await refreshList();
    const cleared = memoryPanel.get().selectedFile === file;
    memoryPanel.patch({
      deleting: false,
      ...(cleared ? { ...EMPTY_DRAFT_STATE, ...CLEARED_DETAIL } : {}),
    });
  } catch (e) {
    memoryPanel.patch({ deleting: false, deleteError: errorMessage(e) });
  }
}

export function resolveMemoryConflict(mode: "overwrite" | "discard"): void {
  const state = memoryPanel.get();
  if (state.conflict === null || state.saving) return;
  if (mode === "discard") {
    memoryPanel.patch({ conflict: null, saveError: null });
    if (state.selectedFile !== null) void loadNoteDetail(state.selectedFile, state.selectedArchived);
    return;
  }
  const file = state.selectedFile;
  const draft = state.draft;
  if (file === null || draft === null) return;
  memoryPanel.patch({ saving: true, saveError: null });
  void (async () => {
    try {
      const written = await saveMemoryNoteRequest(file, draft, { force: true });
      await refreshList();
      memoryPanel.patch({
        saving: false,
        baseline: draft,
        openedMtime: written.mtime,
        conflict: null,
      });
    } catch (e) {
      memoryPanel.patch({ saving: false, saveError: errorMessage(e) });
    }
  })();
}

function requestMemoryLeave(intent: MainViewLeaveIntent): Promise<boolean> {
  return requestMainViewLeave({ view: "memory", intent });
}

const DREAM_POLL_MS = 3_000;

let dreamPollTimer: ReturnType<typeof setTimeout> | null = null;
let dreamsRefreshing = false;

function clearDreamPoll(): void {
  if (dreamPollTimer === null) return;
  clearTimeout(dreamPollTimer);
  dreamPollTimer = null;
}

function scheduleDreamPoll(): void {
  if (dreamPollTimer !== null) return;
  dreamPollTimer = setTimeout(() => {
    dreamPollTimer = null;
    void refreshMemoryDreams();
  }, DREAM_POLL_MS);
}

export async function refreshMemoryDreams(): Promise<void> {
  if (dreamsRefreshing) return;
  dreamsRefreshing = true;
  const wasRunning = memoryPanel.get().dreams?.running != null;
  try {
    const dreams = await fetchMemoryDreams();
    memoryPanel.patch({ dreams, dreamsLoading: false, dreamsError: null });
    if (dreams.running !== null) {
      scheduleDreamPoll();
      return;
    }
    clearDreamPoll();
    if (wasRunning) await refreshList();
  } catch (e) {
    clearDreamPoll();
    memoryPanel.patch({ dreamsLoading: false, dreamsError: errorMessage(e) });
  } finally {
    dreamsRefreshing = false;
  }
}

export function loadMemoryDreams(): void {
  const state = memoryPanel.get();
  if (!state.loaded || state.dreamsLoading || dreamsRefreshing) return;
  if (state.dreams !== null || state.dreamsError !== null) return;
  memoryPanel.patch({ dreamsLoading: true });
  void refreshMemoryDreams();
}

export function retryMemoryDreams(): void {
  memoryPanel.patch({ dreamsError: null, dreamsLoading: true });
  void refreshMemoryDreams();
}

export async function startMemoryDream(): Promise<void> {
  const state = memoryPanel.get();
  if (state.startingDream || state.dreams?.running != null) return;
  memoryPanel.patch({ startingDream: true, dreamsError: null });
  try {
    await startMemoryDreamRequest();
    memoryPanel.patch({ startingDream: false });
    await refreshMemoryDreams();
  } catch (e) {
    if (e instanceof MemoryDreamBusyError) {
      memoryPanel.patch({ startingDream: false });
      await refreshMemoryDreams();
      return;
    }
    memoryPanel.patch({ startingDream: false, dreamsError: errorMessage(e) });
  }
}

export function toggleMemoryDreamRun(runId: string): void {
  const state = memoryPanel.get();
  if (state.openDreamRunId === runId) {
    memoryPanel.patch({
      openDreamRunId: null,
      dreamRecord: null,
      dreamRecordLoading: false,
      dreamRecordError: null,
    });
    return;
  }
  memoryPanel.patch({ openDreamRunId: runId, dreamRecord: null, dreamRecordLoading: true, dreamRecordError: null });
  void (async () => {
    try {
      const record = await fetchMemoryDreamRun(runId);
      if (memoryPanel.get().openDreamRunId !== runId) return;
      memoryPanel.patch({ dreamRecord: record, dreamRecordLoading: false });
    } catch (e) {
      if (memoryPanel.get().openDreamRunId !== runId) return;
      memoryPanel.patch({ dreamRecordLoading: false, dreamRecordError: errorMessage(e) });
    }
  })();
}

const memoryAdapter: PanelViewAdapter<MemoryViewState, MemoryPage, void, void> = {
  kind: "memory",
  initial: INITIAL,
  rootPage: ROOT_PAGE,
  loadPolicy: "once",
  key: () => "memory",
  release() {
    clearDreamPoll();
  },
  async load(_key, { patch, signal }) {
    patch({
      loading: true,
      loaded: false,
      loadError: null,
      disabled: false,
      notes: [],
      archivedNotes: [],
      digest: EMPTY_MEMORY_DIGEST,
    });
    try {
      const data = await fetchMemoryNotes(memoryCwd, signal);
      patch({ loading: false, loaded: true, ...memoryListingPatch(data) });
      void refreshMemoryDreams();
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
