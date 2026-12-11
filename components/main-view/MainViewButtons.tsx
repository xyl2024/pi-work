"use client";

import type { ReactNode } from "react";
import styles from "./main-view.module.css";

export interface MainViewButtonProps {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

export function MainViewPrimaryButton({ children, onClick, disabled = false }: MainViewButtonProps) {
  return (
    <button
      type="button"
      data-hit
      data-hit-surface
      className={styles.primaryButton}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function MainViewGhostButton({ children, onClick, disabled = false }: MainViewButtonProps) {
  return (
    <button
      type="button"
      data-hit
      data-hit-surface
      className={styles.ghostButton}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function MainViewDangerTextButton({ children, onClick, disabled = false }: MainViewButtonProps) {
  return (
    <button
      type="button"
      data-hit
      data-hit-surface
      className={styles.dangerTextButton}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
