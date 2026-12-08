"use client";

import type { ReactNode } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
import styles from "./main-view.module.css";

export interface MainViewDangerIconButtonProps {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

export function MainViewDangerIconButton({
  label,
  icon,
  onClick,
  disabled = false,
}: MainViewDangerIconButtonProps) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        data-hit="44"
        data-hit-surface
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={styles.dangerIconButton}
      >
        {icon}
      </button>
    </Tooltip>
  );
}
