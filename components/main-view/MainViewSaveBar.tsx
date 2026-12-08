"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { selectMainViewSavePhase, type MainViewSaveState } from "@/lib/shared/main-view-save-phase";
import styles from "./main-view.module.css";

export interface MainViewSaveBarProps {
  state: MainViewSaveState;
  onRetry?: () => void;
  blockedMessage?: string | null;
  onBlockedClick?: () => void;
  unsavedLabel?: string;
  actions?: ReactNode;
}

export function MainViewSaveBar({
  state,
  onRetry,
  blockedMessage = null,
  onBlockedClick,
  unsavedLabel,
  actions = null,
}: MainViewSaveBarProps) {
  const { t } = useI18n();
  const phase = selectMainViewSavePhase(state);

  if (phase === "hidden" && actions === null) return null;

  return (
    <div className={styles.saveBar} data-hit-surface>
      {phase !== "hidden" && (
        <div className={styles.saveBarStatus} role={phase === "failed" ? "alert" : "status"}>
          {phase === "saving" && <span>{t("Saving...")}</span>}
          {phase === "unsaved" && <span>{unsavedLabel ?? t("Unsaved changes")}</span>}
          {phase === "blocked" && (
            <button type="button" data-hit="44" className={styles.saveBarProblem} onClick={onBlockedClick}>
              {blockedMessage ?? t("Fix the highlighted problem")}
            </button>
          )}
          {phase === "failed" && (
            <>
              <span>
                {t("Save failed")}
                {state.saveError !== null ? `: ${state.saveError}` : ""}
              </span>
              {onRetry !== undefined && (
                <button type="button" data-hit="44" className={styles.stateAction} onClick={onRetry}>
                  {t("Retry")}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {actions !== null && <div className={styles.saveBarActions}>{actions}</div>}
    </div>
  );
}
