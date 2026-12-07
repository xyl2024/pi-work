"use client";

import { useCallback } from "react";
import { useI18n } from "@/hooks/useI18n";
import { memoryScopeCwd } from "@/lib/shared/memory-view";
import type { MemoryNoteState } from "@/lib/shared/memory-note";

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

export function useMemoryStateLabel(): (state: MemoryNoteState) => string {
  const { t } = useI18n();
  return useCallback(
    (state) => {
      if (state === "verified") return t("Verified");
      if (state === "refuted") return t("Refuted");
      return t("Unverified");
    },
    [t],
  );
}

export function memoryStateColor(state: MemoryNoteState): string {
  if (state === "verified") return "var(--success)";
  if (state === "refuted") return "var(--error)";
  return "var(--warning)";
}
