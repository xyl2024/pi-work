"use client";

import { useSyncExternalStore } from "react";
import type { Workspace } from "@/lib/shared/types";
import type { CwdSettingsSectionId } from "@/components/cwd-settings/registry";

export interface CwdSettingsPanelTarget {
  cwd: string;
  section: CwdSettingsSectionId;
  workspace: Workspace;
}

let target: CwdSettingsPanelTarget | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): CwdSettingsPanelTarget | null {
  return target;
}

export function openCwdSettingsPanel(workspace: Workspace, section: CwdSettingsSectionId): void {
  target = { cwd: workspace.cwd, section, workspace };
  emit();
}

export function closeCwdSettingsPanel(): void {
  if (target === null) return;
  target = null;
  emit();
}

export function useCwdSettingsPanelTarget(): CwdSettingsPanelTarget | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
