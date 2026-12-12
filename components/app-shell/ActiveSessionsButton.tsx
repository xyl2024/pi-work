"use client";

import { useCallback, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { basenameOf } from "@/lib/shared/cwd-basename";
import type { ActiveSessionRow } from "@/lib/shared/running-sessions";
import { PopoverPortal, useDismissableLayer } from "@/components/ui/popover";

export interface ActiveSessionsButtonProps {
  sessions: readonly ActiveSessionRow[];
  onOpenSession: (sessionId: string) => void;
}

export function ActiveSessionsButton({ sessions, onOpenSession }: ActiveSessionsButtonProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const handleDismiss = useCallback(() => setOpen(false), []);

  useDismissableLayer({
    enabled: open,
    containerRef: triggerRef,
    contentRef: popoverRef,
    triggerRef,
    onDismiss: handleDismiss,
  });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-shell-active-trigger=""
        aria-label={t("Active sessions")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="rounded-[var(--radius-xs)] hover:bg-[var(--bg-hover)]"
        style={{
          display: "inline-flex",
          alignItems: "center",
          marginLeft: 8,
          padding: "3px 6px",
          border: "none",
          background: open ? "var(--bg-hover)" : "transparent",
          color: "var(--text-faint)",
          font: "inherit",
          lineHeight: 1,
          whiteSpace: "nowrap",
          cursor: "pointer",
        }}
      >
        {t("Active sessions")}:{" "}
        <span style={{ color: sessions.length > 0 ? "var(--accent)" : "inherit" }}>{sessions.length}</span>
      </button>
      <PopoverPortal
        open={open}
        triggerRef={triggerRef}
        popoverRef={popoverRef}
        gap={6}
        contentDeps={[sessions]}
        ariaLabel={t("Active sessions")}
        style={{
          minWidth: 220,
          maxWidth: 320,
          maxHeight: 320,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          padding: 4,
          background: "var(--bg-elevated)",
          color: "var(--text)",
          borderRadius: "var(--radius-md)",
          boxShadow: "var(--elevation-prominent)",
        }}
      >
        {sessions.length === 0 ? (
          <div style={{ padding: "6px 8px", fontSize: 12, color: "var(--text-dim)" }}>{t("No running sessions")}</div>
        ) : (
          sessions.map((session) => (
            <button
              key={session.id}
              type="button"
              data-active-session={session.id}
              onClick={() => {
                setOpen(false);
                onOpenSession(session.id);
              }}
              className="items-start gap-1 rounded-[var(--radius-xs)] hover:bg-[var(--bg-hover)]"
              style={{
                display: "flex",
                flexDirection: "column",
                width: "100%",
                padding: "6px 8px",
                border: "none",
                background: "transparent",
                color: "inherit",
                font: "inherit",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              <span
                style={{
                  maxWidth: 300,
                  fontSize: 12,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {session.title}
              </span>
              {session.cwd && (
                <span
                  style={{
                    maxWidth: 300,
                    fontSize: 11,
                    color: "var(--text-dim)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {basenameOf(session.cwd)}
                </span>
              )}
            </button>
          ))
        )}
      </PopoverPortal>
    </>
  );
}
