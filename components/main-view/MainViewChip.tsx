"use client";

import styles from "./main-view.module.css";

export interface MainViewChipProps {
  label: string;
  active: boolean;
  onClick: () => void;
}

export function MainViewChip({ label, active, onClick }: MainViewChipProps) {
  return (
    <button
      type="button"
      data-hit="44"
      data-hit-surface
      aria-pressed={active}
      onClick={onClick}
      className={active ? `${styles.chip} ${styles.chipActive}` : styles.chip}
    >
      {label}
    </button>
  );
}
