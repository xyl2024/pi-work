"use client";

import { useEffect, useRef } from "react";
import type { WorkspacesResponse } from "@/lib/shared/types";
import {
  openApiPanel,
  selectOpenApiProjects,
  useOpenApiPanel,
} from "@/lib/client/open-api-panel-store";
import { MainViewMasterDetail } from "./MainViewMasterDetail";
import { CwdProjectIcon } from "../files/CwdProjectIcon";
import { useCwdAlias, initCwdAliases } from "@/hooks/cwdAliasStore";
import { useI18n } from "@/hooks/useI18n";

interface ConfiguredEntry {
  cwd: string;
  enabled: boolean;
}

function basenameOf(cwd: string): string {
  const parts = cwd.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? cwd;
}

function ProjectRow({ cwd, enabled }: { cwd: string; enabled: boolean }) {
  const { t } = useI18n();
  const alias = useCwdAlias(cwd);
  const selected = openApiPanel.get().selectedCwd === cwd;
  return (
    <button
      type="button"
      onClick={() => openApiPanel.select(cwd)}
      aria-pressed={selected}
      title={cwd}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        padding: "7px 9px",
        border: "none",
        borderRadius: "var(--radius-sm)",
        background: selected ? "var(--bg-selected)" : "none",
        color: "var(--text)",
        cursor: "pointer",
        textAlign: "left",
      }}
    >
      <span
        aria-hidden
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          color: "var(--accent)",
        }}
      >
        <CwdProjectIcon cwd={cwd} size={14} />
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontSize: 12.5,
        }}
      >
        {alias ?? basenameOf(cwd)}
      </span>
      {enabled && (
        <span
          aria-label={t("Active")}
          style={{
            flexShrink: 0,
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: "var(--text-dim)",
          }}
        />
      )}
    </button>
  );
}

function ProjectList() {
  const { rows } = useOpenApiPanel();
  return (
    <div data-scroll-side style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "8px 8px 18px" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
        {rows.map((row) => (
          <ProjectRow key={row.cwd} cwd={row.cwd} enabled={row.enabled} />
        ))}
      </div>
    </div>
  );
}

function ProjectDetail() {
  const { selectedCwd } = useOpenApiPanel();
  const alias = useCwdAlias(selectedCwd);
  if (selectedCwd === null) return null;
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "16px 18px" }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>
        {alias ?? basenameOf(selectedCwd)}
      </div>
      <div
        style={{
          marginTop: 4,
          fontSize: 11,
          color: "var(--text-muted)",
          fontFamily: "var(--font-mono)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {selectedCwd}
      </div>
    </div>
  );
}

export function OpenApiPanel({
  cwd,
  onExit,
  visible = true,
}: {
  cwd: string | null;
  onExit?: () => void;
  visible?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { selectedCwd } = useOpenApiPanel();

  useEffect(() => {
    initCwdAliases();
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [credentialRes, workspacesRes] = await Promise.all([
        fetch("/api/open-api-credential"),
        fetch("/api/workspaces?limit=all"),
      ]);
      if (cancelled) return;
      const credential = credentialRes.ok
        ? ((await credentialRes.json()) as { entries: ConfiguredEntry[] })
        : { entries: [] as ConfiguredEntry[] };
      const workspaces = workspacesRes.ok
        ? ((await workspacesRes.json()) as WorkspacesResponse)
        : { workspaces: [] };
      openApiPanel.init(
        selectOpenApiProjects(workspaces.workspaces, credential.entries),
        cwd,
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [cwd]);

  return (
    <MainViewMasterDetail
      containerRef={containerRef}
      titleKey={null}
      onBack={null}
      list={<ProjectList />}
      detail={() => <ProjectDetail />}
      hasDetail={selectedCwd !== null}
      onClearDetail={() => {
        const first = openApiPanel.get().rows[0];
        if (first) openApiPanel.select(first.cwd);
      }}
      onExit={onExit}
      visible={visible}
      focusKey={selectedCwd ?? ""}
    />
  );
}
