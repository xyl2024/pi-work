"use client";

import type { ReactNode, Ref } from "react";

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
      className="pointer-events-auto relative grid h-7 w-7 place-items-center border hover:bg-[var(--bg-hover)]"
      style={{
        borderRadius: "var(--radius-xs)",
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
            top: -5,
            left: -5,
            minWidth: 15,
            height: 15,
            padding: "0 3px",
            borderRadius: "var(--radius-pill)",
            background: "var(--accent)",
            color: "var(--bg)",
            fontSize: 9,
            fontWeight: 700,
            fontFamily: "var(--font-mono)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 0 0 2px var(--bg-panel)",
          }}
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}
