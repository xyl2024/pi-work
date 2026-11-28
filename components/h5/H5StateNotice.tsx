"use client";

import { useI18n } from "@/hooks/useI18n";

export interface H5StateNoticeAction {
  label: string;
  onClick: () => void;
}

export interface H5StateNoticeProps {
  title: string;
  detail?: string;
  actions?: H5StateNoticeAction[];
  overlay?: boolean;
}

export function H5StateNotice({ title, detail, actions = [], overlay = false }: H5StateNoticeProps) {
  const { t } = useI18n();
  return (
    <div
      role={overlay ? "alertdialog" : "status"}
      aria-modal={overlay || undefined}
      style={{
        position: overlay ? "absolute" : "static",
        inset: overlay ? 0 : undefined,
        zIndex: overlay ? 70 : undefined,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        height: overlay ? undefined : "100dvh",
        padding: 24,
        background: "var(--bg-app)",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text)" }}>{title}</div>
      {detail && <div style={{ fontSize: 13, color: "var(--text-muted)" }}>{detail}</div>}
      {actions.length > 0 && (
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          {actions.map((action, index) => (
            <button
              key={action.label}
              type="button"
              autoFocus={index === 0}
              onClick={action.onClick}
              style={{
                padding: "6px 14px",
                background: index === 0 ? "var(--accent)" : "transparent",
                border: `1px solid ${index === 0 ? "var(--accent)" : "var(--border)"}`,
                borderRadius: "var(--radius-xs)",
                color: index === 0 ? "var(--bg)" : "var(--text)",
                fontWeight: index === 0 ? 600 : 400,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              {t(action.label)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
