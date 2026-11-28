"use client";

import type { ReactNode } from "react";
import {
  mainViewListRowIds,
  selectMainViewListPhase,
  type MainViewListStateInput,
} from "@/lib/shared/main-view-list-state";
import { MainViewState } from "./MainViewState";
import { MainViewListNavProvider, useMainViewListNav } from "./useMainViewListNav";
import styles from "./main-view.module.css";

export interface MainViewListGroup {
  key: string;
  title: string;
  count?: number | null;
  ids: readonly string[];
  rows: ReactNode;
}

export interface MainViewListProps {
  ids?: readonly string[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  listState: MainViewListStateInput;
  groups?: readonly MainViewListGroup[];
  rows?: ReactNode;
  skeletonRows?: number;
  onRetry?: () => void;
  empty?: ReactNode;
  noMatch?: ReactNode;
  onClearSearch?: () => void;
  ariaLabel?: string;
}

export function MainViewList({
  ids = [],
  selectedId,
  onSelect,
  listState,
  groups,
  rows = null,
  skeletonRows,
  onRetry,
  empty,
  noMatch,
  onClearSearch,
  ariaLabel,
}: MainViewListProps) {
  const nav = useMainViewListNav({
    ids: mainViewListRowIds(groups ?? [], ids),
    selectedId,
    onSelect,
  });
  const phase = selectMainViewListPhase(listState);

  return (
    <div ref={nav.containerRef} data-scroll-side className={styles.list} aria-label={ariaLabel}>
      {phase !== "ready" ? (
        <MainViewState
          phase={phase}
          skeletonRows={skeletonRows}
          errorMessage={listState.error}
          onRetry={onRetry}
          empty={empty}
          noMatch={noMatch}
          onClearSearch={onClearSearch}
        />
      ) : (
        <MainViewListNavProvider nav={nav}>
          {groups === undefined
            ? rows
            : groups.map((group) => (
                <section key={group.key} className={styles.group}>
                  <div className={styles.groupHeader}>
                    <span className={styles.groupTitle}>{group.title}</span>
                    {group.count != null && <span className={styles.groupCount}>{group.count}</span>}
                  </div>
                  <div className={styles.groupRows}>{group.rows}</div>
                </section>
              ))}
        </MainViewListNavProvider>
      )}
    </div>
  );
}
