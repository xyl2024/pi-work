"use client";

import type { ReactNode } from "react";
import styles from "./main-view.module.css";

export function MainViewNameBadge({ children }: { children: ReactNode }) {
  return <span className={styles.rowNameBadge}>{children}</span>;
}
