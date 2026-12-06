"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/hooks/useI18n";
import { SANDBOX_MODE_LABEL, isSandboxMode } from "@/lib/shared/sandbox-policy";
import type { PendingPermissionRequest, Decision } from "@/hooks/usePendingPermissions";

interface Props {
  request: PendingPermissionRequest;
  onDecide: (decision: Decision) => void;
}

const COMMAND_PREVIEW_MAX = 600;

export function PermissionDialog({ request, onDecide }: Props) {
  const { t } = useI18n();
  const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setPortalEl(document.body);
  }, []);

  useEffect(() => {
    if (!portalEl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onDecide("rejected");
      } else if (e.key === "Enter") {
        e.preventDefault();
        onDecide("allowed_once");
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [portalEl, onDecide]);

  const truncated = request.command.length > COMMAND_PREVIEW_MAX;
  const commandText = truncated
    ? request.command.slice(0, COMMAND_PREVIEW_MAX) + "\n…"
    : request.command;
  const targetMode = isSandboxMode(request.targetMode) ? request.targetMode : null;
  const allowLabel = targetMode === null
    ? t("Allow once")
    : t("Allow {mode} for this call only", { mode: t(SANDBOX_MODE_LABEL[targetMode]) });
  const allowSessionLabel = targetMode === null
    ? null
    : t("Allow {mode} for this session", { mode: t(SANDBOX_MODE_LABEL[targetMode]) });

  if (!portalEl) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDecide("rejected");
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10001,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        style={{
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-sm)",
          padding: 20,
          minWidth: 360,
          maxWidth: 560,
          boxShadow: "var(--elevation-prominent)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
          {t("A call needs a wider sandbox")}
        </div>
        {targetMode !== null && (
          <div style={{ fontSize: 12, color: "var(--text)" }}>{allowLabel}</div>
        )}
        {request.justification && (
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {t("Reason: {reason}", { reason: request.justification })}
          </div>
        )}
        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {t("Agent wants to run this now:")}
        </div>
        <pre
          style={{
            background: "var(--bg-subtle)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-xs)",
            padding: 10,
            margin: 0,
            fontFamily: "var(--font-mono)",
            fontSize: 12,
            color: "var(--text)",
            maxHeight: 220,
            overflow: "auto",
            whiteSpace: "pre-wrap",
            wordBreak: "break-all",
          }}
        >
          {commandText}
        </pre>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
          <button
            onClick={() => onDecide("rejected")}
            style={{
              padding: "6px 14px",
              background: "transparent",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-xs)",
              color: "var(--text)",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            {t("Deny")}
          </button>
          <button
            autoFocus
            onClick={() => onDecide("allowed_once")}
            style={{
              padding: "6px 14px",
              background: "var(--accent)",
              border: "1px solid var(--accent)",
              borderRadius: "var(--radius-xs)",
              color: "var(--bg)",
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {allowLabel}
          </button>
          {allowSessionLabel && (
            <button
              onClick={() => onDecide("allowed_session")}
              style={{
                padding: "6px 14px",
                background: "transparent",
                border: "1px solid var(--accent)",
                borderRadius: "var(--radius-xs)",
                color: "var(--text)",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              {allowSessionLabel}
            </button>
          )}
        </div>
        {allowSessionLabel && (
          <div style={{ fontSize: 12, color: "var(--text-muted)", textAlign: "right" }}>
            {t("This session stops asking after this call.")}
          </div>
        )}
      </div>
    </div>,
    portalEl
  );
}