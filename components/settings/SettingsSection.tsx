"use client";

import type { ReactNode } from "react";
import styles from "./SettingsModal.module.css";

export function SettingsSection({
  titleId,
  description,
  children,
}: {
  titleId: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={titleId} className={styles.page}>
      {description && <p className={styles.pageDescription}>{description}</p>}
      {children}
    </section>
  );
}
