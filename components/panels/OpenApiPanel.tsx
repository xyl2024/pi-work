"use client";

import { useEffect, useRef, useState } from "react";
import type { WorkspacesResponse } from "@/lib/shared/types";
import {
  DEFAULT_OPEN_API_EXECUTION_CONFIG,
  type OpenApiConfiguredProject,
  type OpenApiExecutionConfig,
} from "@/lib/shared/open-api-execution-config";
import { basenameOf } from "@/lib/shared/cwd-basename";
import type {
  OpenApiCredentialsState,
  OpenApiCredentialsStore,
} from "@/lib/client/open-api-credentials-store";
import { ExecutionConfigSection } from "./open-api/ExecutionConfigSection";
import {
  openApiPanel,
  selectOpenApiProjects,
  useOpenApiPanel,
} from "@/lib/client/open-api-panel-store";
import { MainViewMasterDetail } from "./MainViewMasterDetail";
import { CwdProjectIcon } from "../files/CwdProjectIcon";
import { useCwdAlias, initCwdAliases } from "@/hooks/cwdAliasStore";
import { useI18n } from "@/hooks/useI18n";
import {
  createOpenApiCredentialsStore,
  curlExample,
  openApiHttpAdapter,
  useOpenApiCredentialsState,
} from "@/lib/client/open-api-credentials-store";
import { copyText } from "@/lib/client/clipboard";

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

function SmallButton({
  children,
  className,
  onClick,
  disabled = false,
}: {
  children: React.ReactNode;
  className?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={className}
      style={{
        flexShrink: 0,
        padding: "6px 10px",
        background: "transparent",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        color: disabled ? "var(--text-dim)" : "var(--text)",
        cursor: disabled ? "default" : "pointer",
        fontSize: 12,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </button>
  );
}

const example = curlExample();

function CredentialSection({
  store,
  state,
}: {
  store: OpenApiCredentialsStore;
  state: OpenApiCredentialsState;
}) {
  const { t } = useI18n();

  const enabled = state.entry?.enabled === true;

  const copy = async (kind: "token" | "example", text: string) => {
    try {
      await copyText(text);
      store.markCopied(kind);
    } catch {
    }
  };

  if (state.phase === "loading") {
    return <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("Loading...")}</span>;
  }

  if (state.phase === "error") {
    return <span style={{ color: "var(--error)", fontSize: 12 }}>{t("Something went wrong. Try again.")}</span>;
  }

  if (!enabled) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
        <span style={{ color: "var(--error)", fontSize: 12 }}>
          {t("Sessions run unattended with every permission granted; a leaked token lets the agent act freely on this machine.")}
        </span>
        <button
          type="button"
          disabled={state.busy}
          className="open-api-credential__ghost"
          onClick={() => { void store.enable(); }}
          style={{
            padding: "7px 12px",
            background: "transparent",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            color: "var(--text)",
            cursor: state.busy ? "default" : "pointer",
            fontSize: 12,
          }}
        >
          {state.busy ? t("Loading...") : t("Enable and generate token")}
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <code
          style={{
            flex: 1, minWidth: 0,
            fontFamily: "var(--font-mono)", fontSize: 11,
            color: "var(--text)",
            background: "var(--bg)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            padding: "6px 8px",
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            userSelect: "all",
          }}
        >
          {state.entry?.token}
        </code>
        <SmallButton className="open-api-credential__ghost" onClick={() => { void copy("token", state.entry?.token ?? ""); }}>
          {state.copied === "token" ? t("Copied") : t("Copy")}
        </SmallButton>
        <SmallButton className="open-api-credential__ghost" disabled={state.busy} onClick={() => { void store.reset(); }}>
          {t("Reset token")}
        </SmallButton>
      </div>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
        <pre
          style={{
            flex: 1, minWidth: 0, margin: 0,
            fontFamily: "var(--font-mono)", fontSize: 11, lineHeight: 1.6,
            color: "var(--text-muted)",
            background: "var(--bg)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            padding: "8px 10px",
            overflowX: "auto",
            whiteSpace: "pre",
          }}
        >{example}</pre>
        <SmallButton className="open-api-credential__ghost" onClick={() => { void copy("example", example); }}>
          {state.copied === "example" ? t("Copied") : t("Copy example")}
        </SmallButton>
      </div>
    </div>
  );
}

function ProjectDetail() {
  const { t } = useI18n();
  const { selectedCwd, drafts } = useOpenApiPanel();
  const alias = useCwdAlias(selectedCwd);
  const [store] = useState(() => createOpenApiCredentialsStore(openApiHttpAdapter));
  const state = useOpenApiCredentialsState(store);

  useEffect(() => {
    if (selectedCwd === null) return;
    store.load(selectedCwd);
  }, [store, selectedCwd]);

  useEffect(() => {
    if (selectedCwd === null || state.entry === null) return;
    openApiPanel.setEnabled(selectedCwd, state.entry.enabled);
  }, [selectedCwd, state.entry]);

  useEffect(() => {
    if (selectedCwd === null || state.phase !== "ready") return;
    if (openApiPanel.get().drafts[selectedCwd]) return;
    const saved = state.entry?.executionConfig ?? null;
    const config = saved ?? DEFAULT_OPEN_API_EXECUTION_CONFIG;
    openApiPanel.setDraft(selectedCwd, config, saved ?? config);
  }, [selectedCwd, state.phase, state.entry]);

  if (selectedCwd === null) return null;

  const savedConfig = state.entry?.executionConfig ?? null;
  const draft = drafts[selectedCwd]?.draft ?? savedConfig ?? DEFAULT_OPEN_API_EXECUTION_CONFIG;

  const handleSave = async (config: OpenApiExecutionConfig) => {
    const ok = await store.saveConfig(config);
    if (ok) openApiPanel.markSaved(selectedCwd, config);
  };

  return (
    <div data-scroll-side style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "16px 18px" }}>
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
      <div style={{ marginTop: 14 }}>
        <CredentialSection store={store} state={state} />
      </div>
      {state.phase === "ready" && (
        <>
          <div style={{ borderTop: "1px solid var(--border)", margin: "14px 0" }} />
          <ExecutionConfigSection
            cwd={selectedCwd}
            config={draft}
            busy={state.busy}
            configError={state.configError}
            onChange={(config) => openApiPanel.setDraft(selectedCwd, config)}
            onSave={(config) => {
              void handleSave(config);
            }}
          />
          <div style={{ marginTop: 14 }}>
            <button
              type="button"
              disabled={state.busy}
              className="open-api-credential__danger"
              onClick={() => { void store.disable(); }}
              style={{
                alignSelf: "flex-start",
                padding: "5px 10px",
                background: "transparent",
                border: "none",
                borderRadius: "var(--radius-sm)",
                color: "var(--error)",
                cursor: state.busy ? "default" : "pointer",
                fontSize: 12,
              }}
            >
              {t("Disable")}
            </button>
          </div>
        </>
      )}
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
        ? ((await credentialRes.json()) as { entries: OpenApiConfiguredProject[] })
        : { entries: [] as OpenApiConfiguredProject[] };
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
