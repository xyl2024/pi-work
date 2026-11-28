"use client";

import type { ReactNode } from "react";
import styles from "./main-view.module.css";

export interface MainViewDangerButtonProps {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

export function MainViewDangerButton({ children, onClick, disabled = false }: MainViewDangerButtonProps) {
  return (
    <button type="button" className={styles.dangerButton} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}
