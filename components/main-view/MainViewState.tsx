"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { MainViewListPhase } from "@/lib/shared/main-view-list-state";
import styles from "./main-view.module.css";

export interface MainViewStateProps {
  phase: MainViewListPhase;
  skeletonRows?: number;
  errorMessage?: string | null;
  onRetry?: () => void;
  empty?: ReactNode;
  noMatch?: ReactNode;
  onClearSearch?: () => void;
}

export function MainViewState({
  phase,
  skeletonRows = 6,
  errorMessage = null,
  onRetry,
  empty = null,
  noMatch = null,
  onClearSearch,
}: MainViewStateProps) {
  const { t } = useI18n();

  if (phase === "ready") return null;

  if (phase === "loading") {
    return (
      <div className={styles.skeleton} role="status" aria-label={t("Loading...")}>
        {Array.from({ length: skeletonRows }, (_, index) => (
          <div key={index} className={styles.skeletonRow}>
            <span className={`${styles.skeletonBar} ${styles.skeletonIcon}`} />
            <span className={`${styles.skeletonBar} ${styles.skeletonName}`} />
          </div>
        ))}
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className={styles.state}>
        <div className={styles.stateError}>{t("Failed to load")}</div>
        {errorMessage !== null && <div className={styles.stateDetail}>{errorMessage}</div>}
        {onRetry !== undefined && (
          <button type="button" data-hit="44" data-hit-surface className={styles.stateAction} onClick={onRetry}>
            {t("Retry")}
          </button>
        )}
      </div>
    );
  }

  if (phase === "no-match") {
    return (
      <div className={styles.state}>
        {noMatch ?? (
          <>
            <div>{t("No matches")}</div>
            {onClearSearch !== undefined && (
              <button type="button" data-hit="44" data-hit-surface className={styles.stateAction} onClick={onClearSearch}>
                {t("Clear search")}
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  return <div className={styles.state}>{empty ?? t("No items")}</div>;
}
