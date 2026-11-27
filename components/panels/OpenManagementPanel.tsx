"use client";

import { useEffect, useRef, useState } from "react";
import type { WorkspacesResponse } from "@/lib/shared/types";
import {
  DEFAULT_OPEN_API_EXECUTION_CONFIG,
  type OpenApiConfiguredProject,
  type OpenApiExecutionConfig,
} from "@/lib/shared/open-api-execution-config";
import {
  OPEN_CHANNELS,
  OPEN_CHANNEL_LABEL_KEYS,
  isOpenChannel,
} from "@/lib/shared/open-management";
import { basenameOf } from "@/lib/shared/cwd-basename";
import type {
  OpenApiCredentialsState,
  OpenApiCredentialsStore,
} from "@/lib/client/open-api-credentials-store";
import type { OpenApiSessionSnapshot } from "@/lib/client/open-api-credentials-store";
import { ExecutionConfigSection } from "./open-api/ExecutionConfigSection";
import {
  openManagementPanel,
  selectOpenManagementProjects,
  useOpenManagementPanel,
} from "@/lib/client/open-management-panel-store";
import { MainViewMasterDetail } from "./MainViewMasterDetail";
import { CwdProjectIcon } from "../files/CwdProjectIcon";
import { SegmentedControl } from "@/components/settings/controls";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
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
  const selected = openManagementPanel.get().selectedCwd === cwd;
  return (
    <button
      type="button"
      onClick={() => openManagementPanel.select(cwd)}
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
  const { rows } = useOpenManagementPanel();
  return (
    <div data-scroll-side style={{ height: "100%", minHeight: 0, overflowY: "auto", padding: "8px 8px 18px" }}>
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

function sessionLabel(session: OpenApiSessionSnapshot | null): string {
  if (!session) return "No active session";
  if (session.phase === "permission_gate") return "Waiting for permission";
  if (session.phase === "compacting") return "Compacting";
  return session.running ? "Running" : "Idle";
}

function ProjectGate({
  store,
  state,
}: {
  store: OpenApiCredentialsStore;
  state: OpenApiCredentialsState;
}) {
  const { t } = useI18n();

  if (state.phase === "error") {
    return <span style={{ color: "var(--error)", fontSize: 12 }}>{t("Something went wrong. Try again.")}</span>;
  }

  if (state.phase !== "ready") return null;

  const enabled = state.entry?.enabled === true;

  return (
    <ToggleSwitch
      on={enabled}
      disabled={state.busy}
      label={t("Open management")}
      onChange={(next) => {
        void (next ? store.enable() : store.disable());
      }}
    />
  );
}

function CredentialSection({
  store,
  state,
}: {
  store: OpenApiCredentialsStore;
  state: OpenApiCredentialsState;
}) {
  const { t } = useI18n();

  const enabled = state.entry?.enabled === true;
  const host = typeof window !== "undefined" ? window.location.origin : "";
  const example = curlExample(host, state.entry?.token ?? "<token>");

  const copy = async (kind: "token" | "example", text: string) => {
    try {
      await copyText(text);
      store.markCopied(kind);
    } catch {
    }
  };

  if (state.phase !== "ready" || !enabled) return null;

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
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ fontSize: 12, color: "var(--text-muted)", flex: 1, minWidth: 0 }}>
          {t("Session")}: {t(sessionLabel(state.entry?.session ?? null))}
        </span>
        <SmallButton className="open-api-credential__ghost" disabled={state.busy} onClick={() => { void store.resetSession(); }}>
          {t("Reset session")}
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

function ApiReference() {
  const { t } = useI18n();
  const rows: Array<{ method: string; path: string; desc: string }> = [
    { method: "POST", path: "/api/open/prompt", desc: t("Send a task to the agent") },
    { method: "GET", path: "/api/open/status", desc: t("Check the current task status") },
    { method: "POST", path: "/api/open/abort", desc: t("Abort the current task") },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end" }}>
        <a
          href="/api/open/openapi.json"
          target="_blank"
          rel="noreferrer"
          style={{
            padding: "4px 10px",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            color: "var(--text)",
            fontSize: 12,
            textDecoration: "none",
          }}
        >
          {t("OpenAPI doc")}
        </a>
      </div>
      {rows.map((row) => (
        <div key={row.path} style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <span
            style={{
              flexShrink: 0,
              fontFamily: "var(--font-mono)",
              fontSize: 11,
              color: "var(--accent)",
              width: 34,
            }}
          >
            {row.method}
          </span>
          <code
            style={{
              flexShrink: 0,
              fontFamily: "var(--font-mono)",
              fontSize: 11,
              color: "var(--text)",
            }}
          >
            {row.path}
          </code>
          <span style={{ fontSize: 12, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {row.desc}
          </span>
        </div>
      ))}
      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
        {t("All requests require the token above as a Bearer token.")}
      </span>
    </div>
  );
}

function ApiChannel({
  cwd,
  store,
  state,
  draft,
  onDraftChange,
  onSave,
}: {
  cwd: string;
  store: OpenApiCredentialsStore;
  state: OpenApiCredentialsState;
  draft: OpenApiExecutionConfig;
  onDraftChange: (config: OpenApiExecutionConfig) => void;
  onSave: (config: OpenApiExecutionConfig) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <CredentialSection store={store} state={state} />
      {state.phase === "ready" && (
        <>
          <div style={{ borderTop: "1px solid var(--border)" }} />
          <ApiReference />
          <ExecutionConfigSection
            cwd={cwd}
            config={draft}
            busy={state.busy}
            configError={state.configError}
            onChange={onDraftChange}
            onSave={onSave}
          />
        </>
      )}
    </div>
  );
}

function H5Channel() {
  return null;
}

function ProjectDetail() {
  const { selectedCwd, drafts, activeChannel } = useOpenManagementPanel();
  const { t } = useI18n();
  const alias = useCwdAlias(selectedCwd);
  const [store] = useState(() => createOpenApiCredentialsStore(openApiHttpAdapter));
  const state = useOpenApiCredentialsState(store);

  useEffect(() => {
    if (selectedCwd === null) return;
    store.load(selectedCwd);
  }, [store, selectedCwd]);

  useEffect(() => {
    if (selectedCwd === null || state.entry === null) return;
    openManagementPanel.setEnabled(selectedCwd, state.entry.enabled);
  }, [selectedCwd, state.entry]);

  useEffect(() => {
    if (selectedCwd === null || state.phase !== "ready") return;
    if (openManagementPanel.get().drafts[selectedCwd]) return;
    const saved = state.entry?.executionConfig ?? null;
    const config = saved ?? DEFAULT_OPEN_API_EXECUTION_CONFIG;
    openManagementPanel.setDraft(selectedCwd, config, saved ?? config);
  }, [selectedCwd, state.phase, state.entry]);

  if (selectedCwd === null) return null;

  const savedConfig = state.entry?.executionConfig ?? null;
  const draft = drafts[selectedCwd]?.draft ?? savedConfig ?? DEFAULT_OPEN_API_EXECUTION_CONFIG;

  const handleSave = async (config: OpenApiExecutionConfig) => {
    const ok = await store.saveConfig(config);
    if (ok) openManagementPanel.markSaved(selectedCwd, config);
  };

  return (
    <div data-scroll-side style={{ height: "100%", minHeight: 0, overflowY: "auto", padding: "16px 18px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 14,
              fontWeight: 700,
              color: "var(--text)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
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
        <ProjectGate store={store} state={state} />
      </div>
      <div style={{ marginTop: 14 }}>
        <SegmentedControl
          value={activeChannel}
          onChange={(value) => {
            if (!isOpenChannel(value)) return;
            openManagementPanel.selectChannel(value);
          }}
          ariaLabel={t("Open management")}
          options={OPEN_CHANNELS.map((channel) => ({
            value: channel,
            label: t(OPEN_CHANNEL_LABEL_KEYS[channel]),
          }))}
        />
      </div>
      <div style={{ marginTop: 14 }}>
        {activeChannel === "api" ? (
          <ApiChannel
            cwd={selectedCwd}
            store={store}
            state={state}
            draft={draft}
            onDraftChange={(config) => openManagementPanel.setDraft(selectedCwd, config)}
            onSave={(config) => {
              void handleSave(config);
            }}
          />
        ) : (
          <H5Channel />
        )}
      </div>
    </div>
  );
}

export function OpenManagementPanel({
  cwd,
  onExit,
  visible = true,
}: {
  cwd: string | null;
  onExit?: () => void;
  visible?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { selectedCwd } = useOpenManagementPanel();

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
      openManagementPanel.init(
        selectOpenManagementProjects(workspaces.workspaces, credential.entries),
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
        const first = openManagementPanel.get().rows[0];
        if (first) openManagementPanel.select(first.cwd);
      }}
      onExit={onExit}
      visible={visible}
      focusKey={selectedCwd ?? ""}
    />
  );
}
