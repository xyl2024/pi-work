"use client";

import { useState } from "react";
import { requestContextSegmentFocus } from "@/hooks/contextSegmentFocusStore";
import { useI18n } from "@/hooks/useI18n";
import { openPanelView } from "@/lib/client/panel-view-opener";
import type { SystemPromptSegmentChange } from "@/lib/shared/system-prompt-segments";
import type { SystemPromptChange } from "@/lib/shared/types";
import { CollapsibleRow } from "./message-view/CollapsibleRow";
import { ToolCallSummary } from "./message-view/ToolCallSummary";
import styles from "./SystemPromptChangeBlock.module.css";

interface Props {
  change: SystemPromptChange;
  spacing?: number;
}

const STATUS_LABEL_KEYS: Record<SystemPromptSegmentChange["status"], string> = {
  added: "Segment added",
  updated: "Segment updated",
  removed: "Segment removed",
};

const STATUS_CLASSES: Record<SystemPromptSegmentChange["status"], string> = {
  added: styles.added,
  updated: styles.updated,
  removed: styles.removed,
};

export function SystemPromptChangeBlock({ change, spacing = 16 }: Props) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const { initial, channel, segments } = change.data;
  const summary = initial
    ? t("All {n} segments", { n: segments.length })
    : segments.map((segment) => t(segment.labelKey)).join(" · ");
  const jumpToSegment = (segmentId: string) => {
    requestContextSegmentFocus(segmentId);
    openPanelView("context");
  };

  return (
    <CollapsibleRow
      expanded={expanded}
      onToggle={() => setExpanded((value) => !value)}
      style={{ marginBottom: spacing }}
      panel={
        <div className="collapsible-row-panel">
          <div className={styles.segments}>
            {segments.map((segment) => (
              <div key={segment.id} className={styles.segmentRow}>
                <button
                  type="button"
                  onClick={() => jumpToSegment(segment.id)}
                  className={segment.mono ? `${styles.segmentButton} ${styles.mono}` : styles.segmentButton}
                >
                  {t(segment.labelKey)}
                </button>
                {!initial && (
                  <span className={`${styles.status} ${STATUS_CLASSES[segment.status]}`}>
                    {t(STATUS_LABEL_KEYS[segment.status])}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      }
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="var(--text-dim)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <path d="M4 6h16" />
        <path d="M4 12h11" />
        <path d="M4 18h14" />
      </svg>
      <span style={{ flexShrink: 0, fontWeight: 500 }}>{t("System prompt updated")}</span>
      {channel === "override" && <span className={styles.note}>{t("Overridden")}</span>}
      {summary !== "" && <ToolCallSummary text={summary} overflow="start" title={summary} />}
    </CollapsibleRow>
  );
}
