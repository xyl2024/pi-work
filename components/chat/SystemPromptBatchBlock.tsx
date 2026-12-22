"use client";

import { FileText } from "lucide-react";
import { useI18n } from "@/hooks/useI18n";
import { systemPromptBatchTitle, type SystemPromptBatch } from "@/lib/shared/system-prompt-batches";
import { CollapsibleRow } from "./message-view/CollapsibleRow";
import { ToolCodePanel } from "./message-view/ToolCodePanel";
import { TOOL_TEXT_BODY_STYLE } from "./message-view/ToolTextBody";
import { useExpansionState } from "./message-view/expansion-state";
import styles from "./SystemPromptBatchBlock.module.css";

interface Props {
  batch: SystemPromptBatch;
  spacing?: number;
}

export function SystemPromptBatchBlock({ batch, spacing = 16 }: Props) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useExpansionState(`system-prompt:${batch.id}`, false);
  const title = systemPromptBatchTitle(batch, t);
  const text = batch.text;

  return (
    <CollapsibleRow
      expanded={expanded}
      onToggle={() => setExpanded((value) => !value)}
      style={{ marginBottom: spacing }}
      panel={
        <div className="collapsible-row-panel">
          {text ? (
            <ToolCodePanel header={<span className={styles.panelHeader}>{t("System prompt")}</span>} copyText={text}>
              <div data-scroll-inset style={TOOL_TEXT_BODY_STYLE}>
                {text}
              </div>
            </ToolCodePanel>
          ) : (
            <div className={styles.empty}>{t("No output")}</div>
          )}
        </div>
      }
    >
      <FileText size={13} aria-hidden style={{ flexShrink: 0, color: "var(--text-dim)" }} />
      <span style={{ flexShrink: 0, fontWeight: 500 }}>{title}</span>
    </CollapsibleRow>
  );
}
