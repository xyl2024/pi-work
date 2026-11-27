"use client";

import { useSyncExternalStore } from "react";
import type {
  OpenApiConfiguredProject,
  OpenApiExecutionConfig,
} from "@/lib/shared/open-api-execution-config";
import {
  DEFAULT_OPEN_CHANNEL,
  type OpenChannel,
} from "@/lib/shared/open-management";
import { type H5Config } from "@/lib/shared/h5-config";
import { registerMainViewLeaveGuard } from "./main-view-leave";

export interface OpenManagementWorkspaceInput {
  cwd: string;
  lastUsed: string;
}

export interface OpenManagementProjectRow {
  cwd: string;
  lastUsed: string | null;
  enabled: boolean;
}

export interface OpenManagementApiDraft {
  draft: OpenApiExecutionConfig;
  saved?: OpenApiExecutionConfig;
}

export interface OpenManagementH5Draft {
  draft: H5Config;
  saved?: H5Config;
}

export interface OpenManagementProjectDrafts {
  api?: OpenManagementApiDraft;
  h5?: OpenManagementH5Draft;
}

export interface OpenManagementPanelState {
  rows: OpenManagementProjectRow[];
  selectedCwd: string | null;
  drafts: Record<string, OpenManagementProjectDrafts>;
  activeChannel: OpenChannel;
}

const INITIAL: OpenManagementPanelState = {
  rows: [],
  selectedCwd: null,
  drafts: {},
  activeChannel: DEFAULT_OPEN_CHANNEL,
};

export function selectOpenManagementProjects(
  workspaces: readonly OpenManagementWorkspaceInput[],
  configured: readonly OpenApiConfiguredProject[],
): OpenManagementProjectRow[] {
  const enabledByCwd = new Map(configured.map((entry) => [entry.cwd, entry.enabled]));
  const sortedWorkspaces = [...workspaces].sort((a, b) =>
    a.lastUsed < b.lastUsed ? 1 : a.lastUsed > b.lastUsed ? -1 : 0,
  );
  const rows: OpenManagementProjectRow[] = sortedWorkspaces.map((workspace) => ({
    cwd: workspace.cwd,
    lastUsed: workspace.lastUsed,
    enabled: enabledByCwd.get(workspace.cwd) ?? false,
  }));
  const seen = new Set(rows.map((row) => row.cwd));
  for (const entry of configured) {
    if (seen.has(entry.cwd)) continue;
    rows.push({ cwd: entry.cwd, lastUsed: null, enabled: entry.enabled });
  }
  return rows;
}

function executionConfigEquals(
  a: OpenApiExecutionConfig,
  b: OpenApiExecutionConfig,
): boolean {
  const modelEquals =
    (a.model === null && b.model === null) ||
    (a.model !== null &&
      b.model !== null &&
      a.model.provider === b.model.provider &&
      a.model.modelId === b.model.modelId);
  const toolNamesEquals =
    (a.toolNames === null && b.toolNames === null) ||
    (a.toolNames !== null &&
      b.toolNames !== null &&
      a.toolNames.length === b.toolNames.length &&
      a.toolNames.every((name, i) => name === b.toolNames?.[i]));
  return modelEquals && toolNamesEquals && a.permissionMode === b.permissionMode && a.thinkingLevel === b.thinkingLevel;
}

export function selectOpenManagementApiDraftDirty(entry?: OpenManagementApiDraft): boolean {
  return entry !== undefined && (entry.saved === undefined || !executionConfigEquals(entry.draft, entry.saved));
}

function h5DraftEquals(a: H5Config, b: H5Config): boolean {
  return (
    a.permissionMode === b.permissionMode &&
    a.thinkingLevel === b.thinkingLevel &&
    a.toolNames.length === b.toolNames.length &&
    a.toolNames.every((name, i) => name === b.toolNames[i]) &&
    modelRefsEqual(a, b)
  );
}

function modelRefsEqual(a: H5Config, b: H5Config): boolean {
  if (a.allowedModels === null || b.allowedModels === null) return a.allowedModels === b.allowedModels;
  if (a.allowedModels.length !== b.allowedModels.length) return false;
  return a.allowedModels.every(
    (model, i) =>
      model.provider === b.allowedModels?.[i].provider &&
      model.modelId === b.allowedModels?.[i].modelId,
  );
}

export function selectOpenManagementH5DraftDirty(entry?: OpenManagementH5Draft): boolean {
  return entry !== undefined && (entry.saved === undefined || !h5DraftEquals(entry.draft, entry.saved));
}

export function selectOpenManagementDraftDirty(
  state: OpenManagementPanelState,
  cwd: string,
  channel: OpenChannel,
): boolean {
  const entry = state.drafts[cwd];
  if (!entry) return false;
  return channel === "api"
    ? selectOpenManagementApiDraftDirty(entry.api)
    : selectOpenManagementH5DraftDirty(entry.h5);
}

export function selectOpenManagementPanelDirty(
  state: OpenManagementPanelState,
): boolean {
  return Object.values(state.drafts).some(
    (entry) => selectOpenManagementApiDraftDirty(entry.api) || selectOpenManagementH5DraftDirty(entry.h5),
  );
}

export function selectDefaultSelection(
  rows: readonly OpenManagementProjectRow[],
  currentCwd: string | null,
): string | null {
  if (currentCwd !== null && rows.some((row) => row.cwd === currentCwd)) return currentCwd;
  return rows[0]?.cwd ?? null;
}

type OpenManagementPanelStore = {
  get(): OpenManagementPanelState;
  subscribe(listener: () => void): () => void;
  useSnapshot(): OpenManagementPanelState;
  init(rows: readonly OpenManagementProjectRow[], currentCwd: string | null): void;
  select(cwd: string): void;
  selectChannel(channel: OpenChannel): void;
  setEnabled(cwd: string, enabled: boolean): void;
  setApiDraft(cwd: string, config: OpenApiExecutionConfig, saved?: OpenApiExecutionConfig): void;
  markApiSaved(cwd: string, config: OpenApiExecutionConfig): void;
  setH5Draft(cwd: string, config: H5Config, saved?: H5Config): void;
  markH5Saved(cwd: string, config: H5Config): void;
  discardDrafts(): void;
  reset(): void;
};

function createOpenManagementPanelStore(): OpenManagementPanelStore {
  let state: OpenManagementPanelState = INITIAL;
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };
  const patch = (partial: Partial<OpenManagementPanelState>) => {
    state = { ...state, ...partial };
    emit();
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    useSnapshot() {
      return useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        () => state,
        () => INITIAL,
      );
    },
    init(rows, currentCwd) {
      const current = state.selectedCwd;
      const keepSelection =
        current !== null && rows.some((row) => row.cwd === current);
      patch({
        rows: [...rows],
        selectedCwd: keepSelection
          ? current
          : selectDefaultSelection(rows, currentCwd),
      });
    },
    select(cwd) {
      if (state.selectedCwd === cwd) return;
      patch({ selectedCwd: cwd });
    },
    selectChannel(channel) {
      if (state.activeChannel === channel) return;
      patch({ activeChannel: channel });
    },
    setEnabled(cwd, enabled) {
      if (!state.rows.some((row) => row.cwd === cwd)) return;
      patch({
        rows: state.rows.map((row) => (row.cwd === cwd ? { ...row, enabled } : row)),
      });
    },
    setApiDraft(cwd, config, saved) {
      const existing = state.drafts[cwd]?.api;
      patch({
        drafts: {
          ...state.drafts,
          [cwd]: {
            ...state.drafts[cwd],
            api: { draft: config, saved: existing?.saved ?? saved },
          },
        },
      });
    },
    markApiSaved(cwd, config) {
      const existing = state.drafts[cwd]?.api;
      if (!existing) return;
      patch({
        drafts: {
          ...state.drafts,
          [cwd]: { ...state.drafts[cwd], api: { ...existing, saved: config } },
        },
      });
    },
    setH5Draft(cwd, config, saved) {
      const existing = state.drafts[cwd]?.h5;
      patch({
        drafts: {
          ...state.drafts,
          [cwd]: {
            ...state.drafts[cwd],
            h5: { draft: config, saved: existing?.saved ?? saved },
          },
        },
      });
    },
    markH5Saved(cwd, config) {
      const existing = state.drafts[cwd]?.h5;
      if (!existing) return;
      patch({
        drafts: {
          ...state.drafts,
          [cwd]: { ...state.drafts[cwd], h5: { ...existing, saved: config } },
        },
      });
    },
    discardDrafts() {
      if (Object.keys(state.drafts).length === 0) return;
      patch({ drafts: {} });
    },
    reset() {
      state = INITIAL;
      emit();
    },
  };
}

export const openManagementPanel = createOpenManagementPanelStore();

registerMainViewLeaveGuard("openManagement", {
  dirty: () => selectOpenManagementPanelDirty(openManagementPanel.get()),
  discard: () => openManagementPanel.discardDrafts(),
});

export function useOpenManagementPanel(): OpenManagementPanelState {
  return openManagementPanel.useSnapshot();
}
