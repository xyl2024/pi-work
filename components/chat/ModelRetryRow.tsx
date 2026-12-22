"use client";

import { useEffect, useState } from "react";
import { Wifi, WifiOff } from "lucide-react";
import { useI18n } from "@/hooks/useI18n";
import type { ModelRetry } from "@/lib/shared/model-retry";
import { CollapsibleRow } from "./message-view/CollapsibleRow";
import { useExpansionState } from "./message-view/expansion-state";
import styles from "./ModelRetryRow.module.css";

export interface ModelRetryRowProps {
  retry: ModelRetry;
  live?: boolean;
  settled?: boolean;
  failed?: boolean;
  cancelled?: boolean;
  spacing?: number;
}

function secondsUntil(deadline: number): number {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1_000));
}

function retrySeconds(milliseconds: number): number {
  return Math.max(1, Math.ceil(milliseconds / 1_000));
}

function formatRetryDelay(milliseconds: number): string {
  if (milliseconds < 1_000) return `${milliseconds} ms`;
  const seconds = milliseconds / 1_000;
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;
}

export function ModelRetryRow({
  retry,
  live = false,
  settled = false,
  failed = false,
  cancelled = false,
  spacing = 8,
}: ModelRetryRowProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useExpansionState(`model-retry:${retry.entryId}`, false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const active = live && !settled && (remaining === null || remaining > 0);
  const inFlight = live && !settled && !active;

  useEffect(() => {
    if (!live || settled) return;
    const deadline = (retry.timestamp ?? Date.now()) + retry.delayMs;
    const update = () => {
      const next = secondsUntil(deadline);
      setRemaining((current) => (current === next ? current : next));
      return next;
    };
    if (update() <= 0) return;
    const timer = window.setInterval(() => {
      if (update() <= 0) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [live, settled, retry.timestamp, retry.delayMs]);

  const label = active
    ? t("Waiting to retry model request")
    : inFlight
      ? t("Retrying model request")
      : cancelled
        ? t("Model request retry cancelled")
        : t("Retried model request");
  const title = `${label} (${retry.attempt}/${retry.maxAttempts})`;
  const seconds = active ? Math.max(1, remaining ?? 1) : retrySeconds(retry.delayMs);

  return (
    <div style={{ marginBottom: spacing }}>
      <CollapsibleRow
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        panel={
          <div className="collapsible-row-panel">
            <div className={styles.details}>
              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>{t("Retry delay")}</span>
                <span className={styles.detailValue}>{formatRetryDelay(retry.delayMs)}</span>
              </div>
              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>{t("Failure reason")}</span>
                <span className={styles.detailValue}>{retry.errorMessage}</span>
              </div>
            </div>
          </div>
        }
      >
        <span role="status" aria-atomic="true" className={styles.status}>
          {title} · {seconds}s
        </span>
        {failed ? (
          <WifiOff size={13} aria-hidden className={styles.iconFailed} />
        ) : (
          <Wifi size={13} aria-hidden className={styles.icon} />
        )}
        <span className={styles.title}>{title}</span>
        <span aria-hidden className={styles.separator} />
        <span aria-hidden className={styles.progress}>
          {seconds}s
        </span>
      </CollapsibleRow>
    </div>
  );
}
