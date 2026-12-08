"use client";

import { useI18n } from "@/hooks/useI18n";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { useMemoryPanel } from "@/lib/client/memory-panel";
import { MemoryDreams } from "./MemoryDreams";
import styles from "./memory.module.css";

export function MemoryDigestPage() {
  const { t } = useI18n();
  const { view } = useMemoryPanel();

  return (
    <MainViewContainer>
      <MainViewDetailHeader title={t("What the next session reads")} />
      <div
        data-scroll-wide
        style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 12px 16px" }}
      >
        <div className={styles.digest}>
          {view.digest.lines.map((line) => (
            <div key={line} className={styles.digestLine}>
              {line}
            </div>
          ))}
          {view.digest.lines.length === 0 && (
            <div className={styles.digestNote}>{t("No memory notes yet, so nothing is injected.")}</div>
          )}
          {view.digest.omitted > 0 && (
            <div className={styles.digestOmitted}>
              {t("{n} more notes are not listed", { n: view.digest.omitted })}
            </div>
          )}
          <div className={styles.digestNote}>
            {t("Sessions read memory once when they start, so edits show up in the next session.")}
          </div>
        </div>
        <MemoryDreams />
      </div>
    </MainViewContainer>
  );
}
