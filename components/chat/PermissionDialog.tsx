"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/hooks/useI18n";
import { SANDBOX_MODE_LABEL, isSandboxMode } from "@/lib/shared/sandbox-policy";
import type { PendingPermissionRequest, Decision } from "@/hooks/usePendingPermissions";

const DEFAULT_DECISIONS: Decision[] = ["allowed_once", "rejected"];

interface Props {
  request: PendingPermissionRequest;
  decisions?: Decision[];
  onDecide: (decision: Decision) => void;
}

const COMMAND_PREVIEW_MAX = 600;

export function PermissionDialog({ request, decisions = DEFAULT_DECISIONS, onDecide }: Props) {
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
  const targetMode = request.targetMode && isSandboxMode(request.targetMode) ? request.targetMode : null;
  const allowLabel = targetMode
    ? t("Allow {mode} for this call only").replace("{mode}", t(SANDBOX_MODE_LABEL[targetMode]))
    : t("Allow once");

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
          {targetMode ? t("One call with a wider sandbox") : t("Permission required")}
        </div>
        {targetMode && (
          <div style={{ fontSize: 12, color: "var(--text)" }}>
            {t("Allow {mode} for this call only").replace("{mode}", t(SANDBOX_MODE_LABEL[targetMode]))}
          </div>
        )}
        {!targetMode && (
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {t("Rule: {name}").replace("{name}", request.ruleName)}
          </div>
        )}
        {request.justification && (
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {t("Reason: {reason}").replace("{reason}", request.justification)}
          </div>
        )}
        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {targetMode
            ? t("Agent wants to run this now:")
            : t("Agent wants to run a potentially dangerous command:")}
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
          {decisions.includes("rejected") && (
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
          )}
          {decisions.includes("allowed_once") && (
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
          )}
        </div>
      </div>
    </div>,
    portalEl
  );
}