"use client";

import { FileViewer } from "@/components/files/FileViewer";
import { GitDiffView } from "@/components/panels/GitDiffView";
import { ICONS } from "@/components/ui/icons";
import { useH5GitStatus } from "@/hooks/useH5GitStatus";
import { useI18n } from "@/hooks/useI18n";
import type { AnyPanelTab } from "@/lib/shared/panelTabs";
import { PANEL_TAB_SPEC_BY_KIND } from "@/lib/shared/panelTabs";

export interface H5RightPanelProps {
  slug: string;
  cwd: string;
  tab: AnyPanelTab | null;
  onClose: () => void;
}

export function H5RightPanel({ slug, cwd, tab, onClose }: H5RightPanelProps) {
  const { t } = useI18n();
  const gitDiffActive = tab?.kind === "gitDiff";
  const gitStatus = useH5GitStatus(slug, cwd, gitDiffActive);

  const title =
    tab === null ? "" : tab.kind === "file" ? (tab.label ?? "") : t(PANEL_TAB_SPEC_BY_KIND[tab.kind].labelKey);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexShrink: 0,
          height: 34,
          padding: "0 4px 0 12px",
          fontSize: 12,
          color: "var(--text-muted)",
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {title}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Close panel")}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 26,
            height: 26,
            padding: 0,
            background: "none",
            border: "none",
            borderRadius: "var(--radius-sm)",
            color: "var(--text-dim)",
            cursor: "pointer",
          }}
        >
          <ICONS.close size={14} />
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
        {tab === null ? (
          <div
            style={{
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--text-dim)",
              fontSize: 12,
            }}
          >
            {t("No file open")}
          </div>
        ) : tab.kind === "file" ? (
          <FileViewer
            filePath={tab.params.path}
            line={tab.params.line}
            revealKey={tab.openCount}
            cwd={cwd}
            rightPanelState="normal"
          />
        ) : gitStatus === null ? (
          <div style={{ padding: 16, color: "var(--text-dim)", fontSize: 12 }}>{t("Loading…")}</div>
        ) : (
          <GitDiffView cwd={cwd} status={gitStatus} />
        )}
      </div>
    </div>
  );
}
