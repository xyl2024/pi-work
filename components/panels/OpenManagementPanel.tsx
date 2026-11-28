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
  OpenManagementCredentialsState,
  OpenManagementCredentialsStore,
  OpenManagementSessionSnapshot,
} from "@/lib/client/open-management-credentials-store";
import type { H5Config } from "@/lib/shared/h5-config";
import { h5IframeSnippet, h5Path } from "@/lib/shared/h5-link";
import { ExecutionConfigSection } from "./open-api/ExecutionConfigSection";
import { H5ConfigSection } from "./open-management/H5ConfigSection";
import {
  openManagementPanel,
  selectOpenManagementProjects,
  useOpenManagementPanel,
} from "@/lib/client/open-management-panel-store";
import { MainViewMasterDetail } from "./MainViewMasterDetail";
import { MainViewBackButton } from "./MainViewBackButton";
import { CwdProjectIcon } from "../files/CwdProjectIcon";
import { SegmentedControl } from "@/components/settings/controls";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useCwdAlias, initCwdAliases } from "@/hooks/cwdAliasStore";
import { useI18n } from "@/hooks/useI18n";
import {
  createOpenManagementCredentialsStore,
  curlExample,
  openManagementHttpAdapter,
  useOpenManagementCredentialsState,
} from "@/lib/client/open-management-credentials-store";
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
  const { t } = useI18n();
  const { rows } = useOpenManagementPanel();
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "16px 16px 8px", flexShrink: 0 }}>
        <MainViewBackButton />
        <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>{t("Open management")}</span>
      </div>
      <div data-scroll-side style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 8px 18px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
          {rows.map((row) => (
            <ProjectRow key={row.cwd} cwd={row.cwd} enabled={row.enabled} />
          ))}
        </div>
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

function sessionLabel(session: OpenManagementSessionSnapshot | null): string {
  if (!session) return "No active session";
  if (session.phase === "permission_gate") return "Waiting for permission";
  if (session.phase === "compacting") return "Compacting";
  return session.running ? "Running" : "Idle";
}

function ProjectGate({
  store,
  state,
}: {
  store: OpenManagementCredentialsStore;
  state: OpenManagementCredentialsState;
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
        void (next ? store.enableAll() : store.disableAll());
      }}
    />
  );
}

function CredentialSection({
  store,
  state,
}: {
  store: OpenManagementCredentialsStore;
  state: OpenManagementCredentialsState;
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
  store: OpenManagementCredentialsStore;
  state: OpenManagementCredentialsState;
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

function H5Channel({
  cwd,
  store,
  state,
  draft,
  onDraftChange,
  onSave,
}: {
  cwd: string;
  store: OpenManagementCredentialsStore;
  state: OpenManagementCredentialsState;
  draft: H5Config;
  onDraftChange: (config: H5Config) => void;
  onSave: (config: H5Config) => void;
}) {
  const { t } = useI18n();
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  if (state.phase === "error") {
    return <span style={{ color: "var(--error)", fontSize: 12 }}>{t("Something went wrong. Try again.")}</span>;
  }
  if (state.phase !== "ready") return null;

  const enabled = state.entry?.enabled === true && state.h5?.enabled === true;
  const slug = state.h5?.slug ?? null;
  const link = origin && slug ? `${origin}${h5Path(slug)}` : "";
  const snippet = origin && slug ? h5IframeSnippet(origin, slug) : "";

  const copy = async (kind: "h5Link" | "h5Iframe", text: string) => {
    try {
      await copyText(text);
      store.markCopied(kind);
    } catch {
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ flex: 1, fontSize: 12, color: "var(--text-muted)" }}>{t("H5 channel")}</span>
        <ToggleSwitch
          on={enabled}
          disabled={state.busy}
          label={t("H5 channel")}
          onChange={(next) => {
            void (next ? store.enableH5() : store.disableH5());
          }}
        />
      </div>
      {enabled && link && (
        <>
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
              {link}
            </code>
            <SmallButton className="open-api-credential__ghost" onClick={() => { void copy("h5Link", link); }}>
              {state.copied === "h5Link" ? t("Copied") : t("Copy link")}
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
            >{snippet}</pre>
            <SmallButton className="open-api-credential__ghost" onClick={() => { void copy("h5Iframe", snippet); }}>
              {state.copied === "h5Iframe" ? t("Copied") : t("Copy snippet")}
            </SmallButton>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              style={{
                padding: "6px 10px",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-sm)",
                color: "var(--text)",
                fontSize: 12,
                textDecoration: "none",
              }}
            >
              {t("Preview in new window")}
            </a>
            <SmallButton className="open-api-credential__ghost" disabled={state.busy} onClick={() => { void store.resetH5Slug(); }}>
              {t("Reset link")}
            </SmallButton>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 12, color: "var(--text-muted)", flex: 1, minWidth: 0 }}>
              {t("Active sessions")}: {state.activeH5Sessions}
            </span>
            <SmallButton
              className="open-api-credential__ghost"
              disabled={state.busy || state.activeH5Sessions === 0}
              onClick={() => { void store.disconnectH5Sessions(); }}
            >
              {t("Disconnect sessions")}
            </SmallButton>
          </div>
        </>
      )}
      <div style={{ borderTop: "1px solid var(--border)" }} />
      <H5ConfigSection
        cwd={cwd}
        config={draft}
        busy={state.busy}
        configError={state.configError}
        onChange={onDraftChange}
        onSave={onSave}
      />
    </div>
  );
}

function ProjectDetail() {
  const { selectedCwd, drafts, activeChannel } = useOpenManagementPanel();
  const { t } = useI18n();
  const alias = useCwdAlias(selectedCwd);
  const [store] = useState(() => createOpenManagementCredentialsStore(openManagementHttpAdapter));
  const state = useOpenManagementCredentialsState(store);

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
    if (openManagementPanel.get().drafts[selectedCwd]?.api) return;
    const saved = state.entry?.api.executionConfig ?? null;
    const config = saved ?? DEFAULT_OPEN_API_EXECUTION_CONFIG;
    openManagementPanel.setApiDraft(selectedCwd, config, saved ?? config);
  }, [selectedCwd, state.phase, state.entry]);

  useEffect(() => {
    if (selectedCwd === null || state.phase !== "ready" || state.h5 === null) return;
    if (openManagementPanel.get().drafts[selectedCwd]?.h5) return;
    openManagementPanel.setH5Draft(selectedCwd, state.h5, state.h5);
  }, [selectedCwd, state.phase, state.h5]);

  if (selectedCwd === null) return null;

  const savedConfig = state.entry?.api.executionConfig ?? null;
  const draft = drafts[selectedCwd]?.api?.draft ?? savedConfig ?? DEFAULT_OPEN_API_EXECUTION_CONFIG;
  const h5Draft = drafts[selectedCwd]?.h5?.draft ?? state.h5 ?? null;

  const handleSave = async (config: OpenApiExecutionConfig) => {
    const ok = await store.saveConfig(config);
    if (ok) openManagementPanel.markApiSaved(selectedCwd, config);
  };

  const handleSaveH5 = async (config: H5Config) => {
    const ok = await store.saveH5Config(config);
    if (ok) openManagementPanel.markH5Saved(selectedCwd, config);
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
            onDraftChange={(config) => openManagementPanel.setApiDraft(selectedCwd, config)}
            onSave={(config) => {
              void handleSave(config);
            }}
          />
        ) : h5Draft ? (
          <H5Channel
            cwd={selectedCwd}
            store={store}
            state={state}
            draft={h5Draft}
            onDraftChange={(config) => openManagementPanel.setH5Draft(selectedCwd, config)}
            onSave={(config) => {
              void handleSaveH5(config);
            }}
          />
        ) : null}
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
