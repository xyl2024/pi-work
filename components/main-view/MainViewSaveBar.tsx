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
  onSave?: () => void;
  saveLabel?: string;
  saveDisabled?: boolean;
  actions?: ReactNode;
}

export function MainViewSaveBar({
  state,
  onRetry,
  blockedMessage = null,
  onBlockedClick,
  unsavedLabel,
  onSave,
  saveLabel,
  saveDisabled = false,
  actions = null,
}: MainViewSaveBarProps) {
  const { t } = useI18n();
  const phase = selectMainViewSavePhase(state);

  if (phase === "hidden" && actions === null) return null;

  return (
    <div className={styles.saveBar}>
      {phase !== "hidden" && (
        <div className={styles.saveBarStatus} role={phase === "failed" ? "alert" : "status"}>
          {phase === "saving" && <span>{t("Saving...")}</span>}
          {phase === "unsaved" && <span>{unsavedLabel ?? t("Unsaved changes")}</span>}
          {phase === "blocked" && (
            <button type="button" className={styles.saveBarProblem} onClick={onBlockedClick}>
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
                <button type="button" className={styles.stateAction} onClick={onRetry}>
                  {t("Retry")}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {actions !== null && <div className={styles.saveBarActions}>{actions}</div>}
      {onSave !== undefined && phase === "unsaved" && (
        <div className={styles.saveBarActions}>
          <button type="button" className={styles.saveBarPrimary} onClick={onSave} disabled={saveDisabled}>
            {saveLabel ?? t("Save")}
          </button>
        </div>
      )}
    </div>
  );
}
