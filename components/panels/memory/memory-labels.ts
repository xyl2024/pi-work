"use client";

import { useCallback } from "react";
import { useI18n } from "@/hooks/useI18n";
import { memoryScopeCwd } from "@/lib/shared/memory-view";
import { MEMORY_NOTE_STATE_TEXT, type MemoryNoteState } from "@/lib/shared/memory-note";

export function useMemoryScopeLabel(): (scope: string) => string {
  const { t } = useI18n();
  return useCallback(
    (scope) => {
      if (scope === "user") return t("User scope");
      if (scope === "machine") return t("Machine scope");
      return memoryScopeCwd(scope) || scope;
    },
    [t],
  );
}

const STATE_COLOR: Record<MemoryNoteState, string> = {
  verified: "var(--success)",
  unverified: "var(--warning)",
  refuted: "var(--error)",
};

export function useMemoryStateLabel(): (state: MemoryNoteState) => string {
  const { t } = useI18n();
  return useCallback((state) => t(MEMORY_NOTE_STATE_TEXT[state].labelKey), [t]);
}

export function memoryStateColor(state: MemoryNoteState): string {
  return STATE_COLOR[state];
}
