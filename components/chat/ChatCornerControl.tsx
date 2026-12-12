"use client";

import type { ReactNode, Ref } from "react";
import { CHAT_CORNER_CONTROL_METRICS as METRICS } from "@/lib/shared/chat-corner-controls";

interface Props {
  label: string;
  count?: number;
  attention?: boolean;
  expanded?: boolean;
  ref?: Ref<HTMLButtonElement>;
  onClick: () => void;
  children: ReactNode;
}

export function ChatCornerControl({ label, count, attention, expanded, ref, onClick, children }: Props) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-expanded={expanded}
      aria-haspopup={expanded === undefined ? undefined : "dialog"}
      data-attention-pulse={attention ? "" : undefined}
      className="pointer-events-auto relative grid place-items-center border hover:bg-[var(--bg-hover)]"
      style={{
        width: METRICS.sizePx,
        height: METRICS.sizePx,
        borderRadius: "var(--radius-pill)",
        background: "var(--bg-panel)",
        borderColor: attention ? "color-mix(in srgb, var(--accent) 55%, var(--border))" : "var(--border)",
        color: "var(--text-muted)",
      }}
    >
      {children}
      {count !== undefined && count > 0 && (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            top: METRICS.badgeOffsetPx,
            left: METRICS.badgeOffsetPx,
            minWidth: METRICS.badgeMinWidthPx,
            height: METRICS.badgeHeightPx,
            padding: "0 3px",
            borderRadius: "var(--radius-pill)",
            background: "var(--accent)",
            color: "var(--bg)",
            fontSize: METRICS.badgeFontSizePx,
            fontWeight: 700,
            fontFamily: "var(--font-mono)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: `0 0 0 ${METRICS.badgeRingPx}px var(--bg-panel)`,
          }}
        >
          {count > METRICS.badgeMaxCount ? `${METRICS.badgeMaxCount}+` : count}
        </span>
      )}
    </button>
  );
}
