"use client";

import { Tooltip } from "../ui/Tooltip";
import { CloseIcon, ClockIcon } from "../ui/icons";
import { useI18n } from "@/hooks/useI18n";

export function FollowUpHint({ text, onRemove }: { text: string; onRemove: () => void }) {
  const { t } = useI18n();
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        flexShrink: 0,
        maxWidth: "min(420px, 60vw)",
        padding: "4px 8px",
        background: "var(--bg-panel)",
        border: "1px solid var(--panel-border)",
        borderRadius: "var(--radius-sm)",
        color: "var(--text-muted)",
        fontSize: 12,
      }}
    >
      <ClockIcon size={11} style={{ color: "var(--accent)", flexShrink: 0 }} />
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{text}</span>
      <Tooltip content={t("Remove")}>
        <button
          type="button"
          onClick={onRemove}
          style={{
            width: 16,
            height: 16,
            border: "none",
            background: "none",
            color: "var(--text-dim)",
            cursor: "pointer",
            padding: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <CloseIcon size={10} />
        </button>
      </Tooltip>
    </span>
  );
}
