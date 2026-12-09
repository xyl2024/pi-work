"use client";

import { useI18n } from "@/hooks/useI18n";
import styles from "../CwdSettingsPanel.module.css";

export function SectionPlaceholder() {
  const { t } = useI18n();
  return <p className={styles.placeholder}>{t("Coming soon")}</p>;
}
