"use client";

import { requestContextSegmentFocus } from "@/hooks/contextSegmentFocusStore";
import { useI18n } from "@/hooks/useI18n";
import { openPanelView } from "@/lib/client/panel-view-opener";
import type { SystemPromptSegmentChange } from "@/lib/shared/system-prompt-segments";
import type { SystemPromptChange } from "@/lib/shared/types";
import styles from "./SystemPromptChangeDivider.module.css";
import { DividerShell } from "./DividerShell";

interface Props {
  change: SystemPromptChange;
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

export function SystemPromptChangeDivider({ change }: Props) {
  const { t } = useI18n();
  const { initial, channel, segments } = change.data;
  const jumpToSegment = (segmentId: string) => {
    requestContextSegmentFocus(segmentId);
    openPanelView("context");
  };

  return (
    <DividerShell
      icon={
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
        >
          <path d="M4 6h16" />
          <path d="M4 12h11" />
          <path d="M4 18h14" />
        </svg>
      }
      title={t("System prompt updated")}
      note={channel === "override" ? t("Overridden") : undefined}
      collapsedLabel={t("View segments")}
      expandedLabel={t("Collapse")}
    >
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
    </DividerShell>
  );
}
