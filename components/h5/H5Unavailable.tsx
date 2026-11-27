"use client";

import { useI18n } from "@/hooks/useI18n";
import styles from "./H5ChatPage.module.css";

export function H5Unavailable() {
  const { t } = useI18n();
  return (
    <div className={styles.unavailable}>
      <div className={styles.unavailableTitle}>{t("This link is unavailable")}</div>
      <div className={styles.unavailableText}>
        {t("Ask for a new link from whoever shared it.")}
      </div>
    </div>
  );
}
