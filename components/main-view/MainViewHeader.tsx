"use client";

import type { ReactNode } from "react";
import { SearchIcon } from "@/components/ui/icons";
import { MainViewBackButton } from "@/components/panels/MainViewBackButton";
import styles from "./main-view.module.css";

export interface MainViewHeaderSearch {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
}

export interface MainViewHeaderProps {
  title: string;
  count?: string | null;
  onBack?: (() => void) | null;
  actions?: ReactNode;
  onNew?: (() => void) | null;
  newLabel?: string;
  search?: MainViewHeaderSearch | null;
  chips?: ReactNode;
}

export function MainViewHeader({
  title,
  count = null,
  onBack,
  actions = null,
  onNew = null,
  newLabel,
  search = null,
  chips = null,
}: MainViewHeaderProps) {
  return (
    <div className={styles.header} data-hit-surface>
      <div className={styles.headerRow}>
        <MainViewBackButton onBack={onBack ?? undefined} />
        <span className={styles.title}>{title}</span>
        {count !== null && <span className={styles.count}>{count}</span>}
        {actions !== null && <div className={styles.headerActions}>{actions}</div>}
        {onNew !== null && newLabel !== undefined && (
          <button type="button" data-hit="44" className={`${styles.primaryButton} ${styles.newButton}`} onClick={onNew}>
            {newLabel}
          </button>
        )}
      </div>
      {chips !== null && <div className={styles.chips}>{chips}</div>}
      {search !== null && (
        <div className={styles.searchField}>
          <SearchIcon
            size={11}
            aria-hidden="true"
            className={styles.searchIcon}
          />
          <input
            type="search"
            value={search.value}
            onChange={(event) => search.onChange(event.target.value)}
            placeholder={search.placeholder}
            aria-label={search.label ?? search.placeholder}
            spellCheck={false}
            autoComplete="off"
            className={styles.searchInput}
          />
        </div>
      )}
    </div>
  );
}
