"use client";

import styles from "./main-view.module.css";
import { Tooltip } from "@/components/ui/Tooltip";

export type MainViewDotTone = "on" | "off" | "unsaved";

export interface MainViewDotProps {
  tone?: MainViewDotTone;
  label?: string;
}

const TONE_CLASS: Record<MainViewDotTone, string> = {
  on: styles.dotOn,
  off: styles.dotOff,
  unsaved: styles.dotUnsaved,
};

export function MainViewDot({ tone = "on", label }: MainViewDotProps) {
  return (
    <Tooltip content={label}>
      <span
        role={label === undefined ? undefined : "img"}
        aria-label={label}
        aria-hidden={label === undefined ? true : undefined}
        className={`${styles.dot} ${TONE_CLASS[tone]}`}
      />
    </Tooltip>
  );
}
