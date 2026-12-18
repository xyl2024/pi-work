"use client";

import { Fragment, useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { requestContextSegmentFocus } from "@/hooks/contextSegmentFocusStore";
import { openPanelView } from "@/lib/client/panel-view-opener";
import { useI18n } from "@/hooks/useI18n";
import { systemPromptSegmentLabel, type SystemPromptSegmentChange } from "@/lib/shared/system-prompt-segments";
import type { SystemPromptChange } from "@/lib/shared/types";
import { CollapsibleRow } from "./message-view/CollapsibleRow";
import { ToolCallSummary } from "./message-view/ToolCallSummary";
import { ToolCodePanel } from "./message-view/ToolCodePanel";
import { TOOL_TEXT_BODY_STYLE } from "./message-view/ToolTextBody";
import styles from "./SystemPromptChangeBlock.module.css";

interface Props {
  change: SystemPromptChange;
  spacing?: number;
  sessionId?: string | null;
}

const STATUS_LABEL_KEYS: Record<SystemPromptSegmentChange["status"], string> = {
  added: "Segment added",
  updated: "Segment updated",
  removed: "Segment removed",
};

export function SystemPromptChangeBlock({ change, spacing = 16, sessionId }: Props) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [fallbackPrompt, setFallbackPrompt] = useState<string | null>(null);
  const { initial, channel, segments, systemPrompt } = change.data;

  useEffect(() => {
    if (!expanded || systemPrompt !== undefined || fallbackPrompt !== null || !sessionId) return;
    let cancelled = false;
    fetch(`/api/agent/${encodeURIComponent(sessionId)}`)
      .then((response) => response.json() as Promise<{ state?: { systemPrompt?: string } }>)
      .then((data) => {
        if (!cancelled) setFallbackPrompt(data.state?.systemPrompt ?? "");
      })
      .catch(() => {
        if (!cancelled) setFallbackPrompt("");
      });
    return () => {
      cancelled = true;
    };
  }, [expanded, systemPrompt, fallbackPrompt, sessionId]);

  const promptText = systemPrompt ?? fallbackPrompt;
  const summary = initial
    ? t("All {n} segments", { n: segments.length })
    : segments
        .map((segment) => `${systemPromptSegmentLabel(segment, t)} ${t(STATUS_LABEL_KEYS[segment.status])}`)
        .join(" · ");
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
          {promptText ? (
            <ToolCodePanel
              header={<span className={styles.panelHeader}>{t("System prompt")}</span>}
              copyText={promptText}
            >
              <div data-scroll-inset style={TOOL_TEXT_BODY_STYLE}>
                {promptText}
              </div>
            </ToolCodePanel>
          ) : promptText === "" ? (
            <div className={styles.empty}>{t("No output")}</div>
          ) : null}
        </div>
      }
    >
      <FileText size={13} aria-hidden style={{ flexShrink: 0, color: "var(--text-dim)" }} />
      <span style={{ flexShrink: 0, fontWeight: 500 }}>{t("System prompt updated")}</span>
      {channel === "override" && <span className={styles.note}>{t("Overridden")}</span>}
      {initial
        ? summary !== "" && <ToolCallSummary text={summary} overflow="end" title={summary} />
        : summary !== "" && (
            <ToolCallSummary text={summary} overflow="end" title={summary}>
              {segments.map((segment, index) => (
                <Fragment key={`${segment.id}:${segment.status}`}>
                  {index > 0 && " · "}
                  <button type="button" className={styles.segmentLink} onClick={() => jumpToSegment(segment.id)}>
                    {systemPromptSegmentLabel(segment, t)}
                  </button>{" "}
                  {t(STATUS_LABEL_KEYS[segment.status])}
                </Fragment>
              ))}
            </ToolCallSummary>
          )}
    </CollapsibleRow>
  );
}
