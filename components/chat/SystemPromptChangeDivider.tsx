"use client";

import { useState } from "react";
import { useCollapseHeight } from "@/hooks/useCollapseHeight";
import { requestContextSegmentFocus } from "@/hooks/contextSegmentFocusStore";
import { useI18n } from "@/hooks/useI18n";
import { openPanelView } from "@/lib/client/panel-view-opener";
import type { SystemPromptSegmentChange } from "@/lib/shared/system-prompt-segments";
import type { SystemPromptChange } from "@/lib/shared/types";
import styles from "./SystemPromptChangeDivider.module.css";

interface Props {
  change: SystemPromptChange;
}

const STATUS_LABEL_KEYS: Record<SystemPromptSegmentChange["status"], string> = {
  added: "Added",
  updated: "Updated",
  removed: "Removed",
};

const STATUS_CLASSES: Record<SystemPromptSegmentChange["status"], string> = {
  added: styles.added,
  updated: styles.updated,
  removed: styles.removed,
};

export function SystemPromptChangeDivider({ change }: Props) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();
  const { initial, channel, segments } = change.data;
  const toggle = () => setExpanded((value) => !value);
  const jumpToSegment = (segmentId: string) => {
    requestContextSegmentFocus(segmentId);
    openPanelView("context");
  };

  return (
    <div role="note" className={expanded ? `${styles.divider} ${styles.dividerExpanded}` : styles.divider}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={expanded}
        aria-label={expanded ? t("Collapse") : t("View segments")}
        className={styles.header}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--accent)"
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
        <span className={styles.title}>{t("System prompt updated")}</span>
        {channel === "override" && <span className={styles.note}>{t("Overridden")}</span>}
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          stroke="var(--text-dim)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={expanded ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron}
        >
          <polyline points="2 3.5 5 6.5 8 3.5" />
        </svg>
      </button>

      <div
        style={{
          height: contentHeight ?? 0,
          overflow: "hidden",
          transition: allowAnim ? "height var(--dur-slow) var(--ease-standard)" : "none",
        }}
      >
        <div ref={contentRef} className={styles.content}>
          {expanded && (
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
          )}
        </div>
      </div>
    </div>
  );
}
