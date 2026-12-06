"use client";

import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "@/components/ui/Tooltip";

export function ManualCallBadge() {
  const { t } = useI18n();
  return (
    <Tooltip
      maxWidth={320}
      content={t(
        "This skill sets disable-model-invocation: true in its frontmatter, so pi never lists it in the system prompt. It can still be invoked explicitly via /skill:name.",
      )}
    >
      <span
        style={{
          fontSize: 10,
          fontWeight: 600,
          padding: "1px 6px",
          borderRadius: "var(--radius-xs)",
          flexShrink: 0,
          whiteSpace: "nowrap",
          background: "var(--bg-subtle)",
          color: "var(--text-dim)",
        }}
      >
        {t("Manual call")}
      </span>
    </Tooltip>
  );
}
