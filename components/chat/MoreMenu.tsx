"use client";

import { useState, useRef, useEffect } from "react";
import { useI18n } from "@/hooks/useI18n";
import { AnimatedPopover } from "../ui/AnimatedPopover";
import { chatInputMetrics, TOOLBAR_ICON_STROKE } from "./chat-input/metrics";

export interface CollapsedMenuEntry {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
}

export interface MoreMenuProps {
  collapsedItems?: CollapsedMenuEntry[];
}

export function MoreMenu({ collapsedItems }: MoreMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const collapsedEntries = collapsedItems ?? [];
  const hasCollapsed = collapsedEntries.length > 0;

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  useEffect(() => {
    if (open && !hasCollapsed) setOpen(false);
  }, [open, hasCollapsed]);

  if (!hasCollapsed) return null;

  return (
    <div ref={containerRef} style={{ position: "relative", display: "flex", alignItems: "center" }}>
      <button
        data-hit
        data-hit-surface
        type="button"
        aria-label={t("More actions")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: chatInputMetrics.toolbarButton,
          height: chatInputMetrics.toolbarButton,
          padding: 0,
          flexShrink: 0,
          border: "none",
          borderRadius: chatInputMetrics.toolbarRadius,
          background: open ? "var(--bg-hover)" : "none",
          color: "var(--text-muted)",
          cursor: "pointer",
          transition: "background var(--dur-base), color var(--dur-base)",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = "var(--bg-hover)";
          e.currentTarget.style.color = "var(--text)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = open ? "var(--bg-hover)" : "none";
          e.currentTarget.style.color = "var(--text-muted)";
        }}
      >
        <svg
          width={chatInputMetrics.toolbarIcon}
          height={chatInputMetrics.toolbarIcon}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={TOOLBAR_ICON_STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="5" r="1.5" />
          <circle cx="12" cy="12" r="1.5" />
          <circle cx="12" cy="19" r="1.5" />
        </svg>
      </button>
      <AnimatedPopover
        open={open}
        role="menu"
        maxHeight={320}
        style={{
          position: "absolute",
          bottom: "calc(100% + 6px)",
          right: 0,
          zIndex: 120,
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
          boxShadow: "var(--elevation-prominent)",
          minWidth: 180,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", padding: "4px" }}>
          {collapsedEntries.map((entry) => (
            <MenuRow
              key={entry.key}
              icon={entry.icon}
              label={entry.label}
              onClick={() => {
                setOpen(false);
                entry.onClick();
              }}
            />
          ))}
        </div>
      </AnimatedPopover>
    </div>
  );
}

function MenuRow({ icon, label, onClick }: { icon?: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      data-hit
      data-hit-surface
      type="button"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 9,
        lineHeight: 1,
        width: "100%",
        padding: "8px 12px",
        border: "none",
        background: "none",
        color: "var(--text-muted)",
        cursor: "pointer",
        fontSize: 12,
        textAlign: "left",
        whiteSpace: "nowrap",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = "var(--bg-hover)";
        e.currentTarget.style.color = "var(--text)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = "none";
        e.currentTarget.style.color = "var(--text-muted)";
      }}
    >
      {icon != null && (
        <span style={{ display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{icon}</span>
      )}
      {label}
    </button>
  );
}
