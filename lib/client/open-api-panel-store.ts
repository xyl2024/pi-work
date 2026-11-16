"use client";

import { useSyncExternalStore } from "react";
import type { OpenApiExecutionConfig } from "@/lib/shared/open-api-execution-config";
import { registerMainViewLeaveGuard } from "./main-view-leave";

export interface OpenApiWorkspaceInput {
  cwd: string;
  lastUsed: string;
}

export interface OpenApiConfiguredInput {
  cwd: string;
  enabled: boolean;
}

export interface OpenApiProjectRow {
  cwd: string;
  lastUsed: string | null;
  enabled: boolean;
}

export interface OpenApiDraft {
  draft: OpenApiExecutionConfig;
  saved: OpenApiExecutionConfig;
}

export interface OpenApiPanelState {
  rows: OpenApiProjectRow[];
  selectedCwd: string | null;
  drafts: Record<string, OpenApiDraft>;
}

const INITIAL: OpenApiPanelState = { rows: [], selectedCwd: null, drafts: {} };

export function selectOpenApiProjects(
  workspaces: readonly OpenApiWorkspaceInput[],
  configured: readonly OpenApiConfiguredInput[],
): OpenApiProjectRow[] {
  const enabledByCwd = new Map(configured.map((entry) => [entry.cwd, entry.enabled]));
  const sortedWorkspaces = [...workspaces].sort((a, b) =>
    a.lastUsed < b.lastUsed ? 1 : a.lastUsed > b.lastUsed ? -1 : 0,
  );
  const rows: OpenApiProjectRow[] = sortedWorkspaces.map((workspace) => ({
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
  return JSON.stringify(a) === JSON.stringify(b);
}

export function selectOpenApiPanelDirty(state: OpenApiPanelState): boolean {
  return Object.values(state.drafts).some(
    (entry) => entry.saved === undefined || !executionConfigEquals(entry.draft, entry.saved),
  );
}

export function selectDefaultSelection(
  rows: readonly OpenApiProjectRow[],
  currentCwd: string | null,
): string | null {
  if (currentCwd !== null && rows.some((row) => row.cwd === currentCwd)) return currentCwd;
  return rows[0]?.cwd ?? null;
}

type OpenApiPanelStore = {
  get(): OpenApiPanelState;
  subscribe(listener: () => void): () => void;
  useSnapshot(): OpenApiPanelState;
  init(rows: readonly OpenApiProjectRow[], currentCwd: string | null): void;
  select(cwd: string): void;
  setEnabled(cwd: string, enabled: boolean): void;
  setDraft(cwd: string, config: OpenApiExecutionConfig, saved?: OpenApiExecutionConfig): void;
  markSaved(cwd: string, config: OpenApiExecutionConfig): void;
  discardDrafts(): void;
  reset(): void;
};

function createOpenApiPanelStore(): OpenApiPanelStore {
  let state: OpenApiPanelState = INITIAL;
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };
  const patch = (partial: Partial<OpenApiPanelState>) => {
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
      patch({ rows: [...rows], selectedCwd: selectDefaultSelection(rows, currentCwd) });
    },
    select(cwd) {
      if (state.selectedCwd === cwd) return;
      patch({ selectedCwd: cwd });
    },
    setEnabled(cwd, enabled) {
      if (!state.rows.some((row) => row.cwd === cwd)) return;
      patch({
        rows: state.rows.map((row) => (row.cwd === cwd ? { ...row, enabled } : row)),
      });
    },
    setDraft(cwd, config, saved) {
      const existing = state.drafts[cwd];
      patch({
        drafts: {
          ...state.drafts,
          [cwd]: { draft: config, saved: existing?.saved ?? saved },
        },
      });
    },
    markSaved(cwd, config) {
      const existing = state.drafts[cwd];
      if (!existing) return;
      patch({
        drafts: {
          ...state.drafts,
          [cwd]: { ...existing, saved: config },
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

export const openApiPanel = createOpenApiPanelStore();

registerMainViewLeaveGuard("openApi", {
  dirty: () => selectOpenApiPanelDirty(openApiPanel.get()),
  discard: () => openApiPanel.discardDrafts(),
});

export function useOpenApiPanel(): OpenApiPanelState {
  return openApiPanel.useSnapshot();
}
