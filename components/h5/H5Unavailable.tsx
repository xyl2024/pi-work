"use client";

import { useI18n } from "@/hooks/useI18n";

export function H5Unavailable() {
  const { t } = useI18n();
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        height: "100dvh",
        padding: 24,
        background: "var(--bg-app)",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text)" }}>
        {t("This link is unavailable")}
      </div>
      <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
        {t("Ask for a new link from whoever shared it.")}
      </div>
    </div>
  );
}
