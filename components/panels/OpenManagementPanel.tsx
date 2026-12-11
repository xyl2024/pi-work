"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WorkspacesResponse } from "@/lib/shared/types";
import {
  DEFAULT_OPEN_API_EXECUTION_CONFIG,
  type OpenApiConfiguredProject,
  type OpenApiExecutionConfig,
} from "@/lib/shared/open-api-execution-config";
import {
  OPEN_CHANNELS,
  OPEN_CHANNEL_LABEL_KEYS,
  filterOpenManagementRows,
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
  selectOpenManagementDraftDirty,
  selectOpenManagementProject,
  selectOpenManagementProjects,
  useOpenManagementPanel,
} from "@/lib/client/open-management-panel-store";
import { MainViewMasterDetail } from "./MainViewMasterDetail";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList } from "@/components/main-view/MainViewList";
import { MainViewListRow } from "@/components/main-view/MainViewListRow";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewState } from "@/components/main-view/MainViewState";
import { MainViewDot } from "@/components/main-view/MainViewDot";
import { MainViewDangerIconButton } from "@/components/main-view/MainViewDangerIconButton";
import { KeyIcon, RefreshIcon, StopIcon } from "@/components/ui/icons";
import { mainViewListSettled } from "@/lib/shared/main-view-list-state";
import { h5ConfigProblem } from "@/lib/shared/h5-config";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { CwdProjectIcon } from "../files/CwdProjectIcon";
import { SegmentedControl } from "@/components/settings/controls";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useCwdAliases, useCwdAlias, initCwdAliases } from "@/hooks/cwdAliasStore";
import { useI18n } from "@/hooks/useI18n";
import {
  createOpenManagementCredentialsStore,
  curlExample,
  openManagementHttpAdapter,
  useOpenManagementCredentialsState,
} from "@/lib/client/open-management-credentials-store";
import { copyText } from "@/lib/client/clipboard";

const CREDENTIAL_ENDPOINT = "/api/open-api-credential";
const WORKSPACES_ENDPOINT = "/api/workspaces?limit=all";

function ProjectList({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  const { rows, selectedCwd, query, loaded, loadError } = useOpenManagementPanel();
  const { map } = useCwdAliases();
  const nameOf = useCallback((cwd: string) => map?.[cwd] ?? basenameOf(cwd), [map]);
  const visible = useMemo(() => filterOpenManagementRows(rows, query, nameOf), [rows, query, nameOf]);

  return (
    <MainViewContainer>
      <MainViewHeader
        title={t("Open management")}
        count={rows.length > 0 ? t("{n} projects", { n: rows.length }) : null}
        search={{
          value: query,
          onChange: openManagementPanel.setQuery,
          placeholder: t("Search projects..."),
        }}
      />
      <MainViewList
        ids={visible.map((row) => row.cwd)}
        selectedId={selectedCwd}
        onSelect={(cwd) => {
          void selectOpenManagementProject(cwd);
        }}
        rows={visible.map((row) => (
          <MainViewListRow
            key={row.cwd}
            id={row.cwd}
            name={nameOf(row.cwd)}
            tooltip={row.cwd}
            leading={<MainViewDot tone={row.enabled ? "on" : "off"} label={row.enabled ? t("Active") : undefined} />}
          />
        ))}
        listState={{
          loaded: mainViewListSettled(loaded, loadError),
          error: loadError,
          totalCount: rows.length,
          visibleCount: visible.length,
          query,
        }}
        onRetry={onRetry}
        onClearSearch={() => openManagementPanel.setQuery("")}
        empty={t("No projects found")}
        ariaLabel={t("Open management")}
      />
    </MainViewContainer>
  );
}

function SmallButton({
  children,
  onClick,
  disabled = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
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
  const confirm = useConfirm();

  const enabled = state.entry?.enabled === true;
  const host = typeof window !== "undefined" ? window.location.origin : "";
  const example = curlExample(host, state.entry?.token ?? "<token>");

  const copy = async (kind: "token" | "example", text: string) => {
    try {
      await copyText(text);
      store.markCopied(kind);
    } catch {}
  };

  const resetToken = async () => {
    const ok = await confirm({
      title: t("Reset token?"),
      description: t("The current token stops working right away. Anything using it must be updated."),
      confirmLabel: t("Reset"),
      destructive: true,
    });
    if (!ok) return;
    await store.reset();
  };

  const resetSession = async () => {
    const ok = await confirm({
      title: t("Reset session?"),
      description: t("The current session is dropped; the next request starts a new one."),
      confirmLabel: t("Reset"),
      destructive: true,
    });
    if (!ok) return;
    await store.resetSession();
  };

  if (state.phase !== "ready" || !enabled) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <code
          style={{
            flex: 1,
            minWidth: 0,
            fontFamily: "var(--font-mono)",
            fontSize: 11,
            color: "var(--text)",
            background: "var(--bg)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            padding: "6px 8px",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            userSelect: "all",
          }}
        >
          {state.entry?.token}
        </code>
        <SmallButton
          onClick={() => {
            void copy("token", state.entry?.token ?? "");
          }}
        >
          {state.copied === "token" ? t("Copied") : t("Copy")}
        </SmallButton>
        <MainViewDangerIconButton
          label={t("Reset token")}
          icon={<KeyIcon width={12} height={12} />}
          disabled={state.busy}
          onClick={() => {
            void resetToken();
          }}
        />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ fontSize: 12, color: "var(--text-muted)", flex: 1, minWidth: 0 }}>
          {t("Session")}: {t(sessionLabel(state.entry?.session ?? null))}
        </span>
        <MainViewDangerIconButton
          label={t("Reset session")}
          icon={<RefreshIcon width={12} height={12} />}
          disabled={state.busy}
          onClick={() => {
            void resetSession();
          }}
        />
      </div>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
        <pre
          style={{
            flex: 1,
            minWidth: 0,
            margin: 0,
            fontFamily: "var(--font-mono)",
            fontSize: 11,
            lineHeight: 1.6,
            color: "var(--text-muted)",
            background: "var(--bg)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            padding: "8px 10px",
            overflowX: "auto",
            whiteSpace: "pre",
          }}
        >
          {example}
        </pre>
        <SmallButton
          onClick={() => {
            void copy("example", example);
          }}
        >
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
          <span
            style={{
              fontSize: 12,
              color: "var(--text-muted)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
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
}: {
  cwd: string;
  store: OpenManagementCredentialsStore;
  state: OpenManagementCredentialsState;
  draft: OpenApiExecutionConfig;
  onDraftChange: (config: OpenApiExecutionConfig) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <CredentialSection store={store} state={state} />
      {state.phase === "ready" && (
        <>
          <div style={{ borderTop: "1px solid var(--border)" }} />
          <ApiReference />
          <ExecutionConfigSection cwd={cwd} config={draft} onChange={onDraftChange} />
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
  attempted,
  onDraftChange,
}: {
  cwd: string;
  store: OpenManagementCredentialsStore;
  state: OpenManagementCredentialsState;
  draft: H5Config;
  attempted: boolean;
  onDraftChange: (config: H5Config) => void;
}) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  if (state.phase !== "ready") return null;

  const enabled = state.entry?.enabled === true && state.h5?.enabled === true;
  const slug = state.h5?.slug ?? null;
  const link = origin && slug ? `${origin}${h5Path(slug)}` : "";
  const snippet = origin && slug ? h5IframeSnippet(origin, slug) : "";

  const copy = async (kind: "h5Link" | "h5Iframe", text: string) => {
    try {
      await copyText(text);
      store.markCopied(kind);
    } catch {}
  };

  const resetLink = async () => {
    const ok = await confirm({
      title: t("Reset link?"),
      description: t("The current H5 link stops working right away. Anything using it must be updated."),
      confirmLabel: t("Reset"),
      destructive: true,
    });
    if (!ok) return;
    await store.resetH5Slug();
  };

  const disconnectSessions = async () => {
    const ok = await confirm({
      title: t("Disconnect sessions?"),
      description: t("Every connected H5 session is disconnected right away."),
      confirmLabel: t("Disconnect"),
      destructive: true,
    });
    if (!ok) return;
    await store.disconnectH5Sessions();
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
                flex: 1,
                minWidth: 0,
                fontFamily: "var(--font-mono)",
                fontSize: 11,
                color: "var(--text)",
                background: "var(--bg)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-sm)",
                padding: "6px 8px",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                userSelect: "all",
              }}
            >
              {link}
            </code>
            <SmallButton
              onClick={() => {
                void copy("h5Link", link);
              }}
            >
              {state.copied === "h5Link" ? t("Copied") : t("Copy link")}
            </SmallButton>
          </div>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
            <pre
              style={{
                flex: 1,
                minWidth: 0,
                margin: 0,
                fontFamily: "var(--font-mono)",
                fontSize: 11,
                lineHeight: 1.6,
                color: "var(--text-muted)",
                background: "var(--bg)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-sm)",
                padding: "8px 10px",
                overflowX: "auto",
                whiteSpace: "pre",
              }}
            >
              {snippet}
            </pre>
            <SmallButton
              onClick={() => {
                void copy("h5Iframe", snippet);
              }}
            >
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
            <MainViewDangerIconButton
              label={t("Reset link")}
              icon={<RefreshIcon width={12} height={12} />}
              disabled={state.busy}
              onClick={() => {
                void resetLink();
              }}
            />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 12, color: "var(--text-muted)", flex: 1, minWidth: 0 }}>
              {t("Active sessions")}: {state.activeH5Sessions}
            </span>
            <MainViewDangerIconButton
              label={t("Disconnect sessions")}
              icon={<StopIcon width={12} height={12} />}
              disabled={state.busy || state.activeH5Sessions === 0}
              onClick={() => {
                void disconnectSessions();
              }}
            />
          </div>
        </>
      )}
      <div style={{ borderTop: "1px solid var(--border)" }} />
      <H5ConfigSection cwd={cwd} config={draft} attempted={attempted} onChange={onDraftChange} />
    </div>
  );
}

function ProjectDetail({ onBack }: { onBack?: () => void }) {
  const panel = useOpenManagementPanel();
  const { selectedCwd, drafts, activeChannel } = panel;
  const { t } = useI18n();
  const alias = useCwdAlias(selectedCwd);
  const [store] = useState(() => createOpenManagementCredentialsStore(openManagementHttpAdapter));
  const state = useOpenManagementCredentialsState(store);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAttempted(false);
  }, [selectedCwd, activeChannel]);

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

  if (selectedCwd === null) {
    return <MainViewState phase="empty" empty={t("Select a project to see its details")} />;
  }

  const savedConfig = state.entry?.api.executionConfig ?? null;
  const draft = drafts[selectedCwd]?.api?.draft ?? savedConfig ?? DEFAULT_OPEN_API_EXECUTION_CONFIG;
  const h5Draft = drafts[selectedCwd]?.h5?.draft ?? state.h5 ?? null;
  const dirty = selectOpenManagementDraftDirty(panel, selectedCwd, activeChannel);
  const blocked = activeChannel === "h5" && h5Draft !== null && h5ConfigProblem(h5Draft) !== null;

  const handleSave = async (config: OpenApiExecutionConfig) => {
    setSaving(true);
    const ok = await store.saveConfig(config);
    setSaving(false);
    if (ok) openManagementPanel.markApiSaved(selectedCwd, config);
  };

  const handleSaveH5 = async (config: H5Config) => {
    setSaving(true);
    const ok = await store.saveH5Config(config);
    setSaving(false);
    if (ok) openManagementPanel.markH5Saved(selectedCwd, config);
  };

  const save = () => {
    if (activeChannel === "api") {
      void handleSave(draft);
      return;
    }
    if (h5Draft === null) return;
    if (blocked) {
      setAttempted(true);
      return;
    }
    void handleSaveH5(h5Draft);
  };

  return (
    <MainViewContainer>
      <div data-scroll-side style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "16px 18px" }}>
        <MainViewDetailHeader
          title={alias ?? basenameOf(selectedCwd)}
          onBack={onBack ?? null}
          mono
          icon={<CwdProjectIcon cwd={selectedCwd} size={14} />}
          badge={dirty ? <MainViewDot tone="unsaved" label={t("Unsaved changes")} /> : null}
          actions={<ProjectGate store={store} state={state} />}
          meta={<span style={{ fontFamily: "var(--font-mono)" }}>{selectedCwd}</span>}
        />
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
          {state.phase === "error" ? (
            <MainViewState phase="error" onRetry={() => store.load(selectedCwd)} errorMessage={null} />
          ) : activeChannel === "api" ? (
            <ApiChannel
              cwd={selectedCwd}
              store={store}
              state={state}
              draft={draft}
              onDraftChange={(config) => openManagementPanel.setApiDraft(selectedCwd, config)}
            />
          ) : h5Draft ? (
            <H5Channel
              cwd={selectedCwd}
              store={store}
              state={state}
              draft={h5Draft}
              attempted={attempted}
              onDraftChange={(config) => openManagementPanel.setH5Draft(selectedCwd, config)}
            />
          ) : null}
        </div>
      </div>
      <MainViewSaveBar
        state={{ dirty, saving, saveError: state.configError, blocked }}
        onRetry={save}
        onBlockedClick={() => setAttempted(true)}
        actions={
          <MainViewPrimaryButton onClick={save} disabled={state.busy || saving}>
            {saving ? t("Saving...") : activeChannel === "api" ? t("Save config") : t("Save H5 config")}
          </MainViewPrimaryButton>
        }
      />
    </MainViewContainer>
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
  const cancelRef = useRef(false);
  const { selectedCwd } = useOpenManagementPanel();

  useEffect(() => {
    initCwdAliases();
  }, []);

  const reload = useCallback(async () => {
    cancelRef.current = false;
    openManagementPanel.startLoad();
    try {
      const [credentialRes, workspacesRes] = await Promise.all([
        fetch("/api/open-api-credential"),
        fetch("/api/workspaces?limit=all"),
      ]);
      if (cancelRef.current) return;
      if (!credentialRes.ok || !workspacesRes.ok) {
        openManagementPanel.failLoad(
          !credentialRes.ok
            ? `${CREDENTIAL_ENDPOINT}: ${credentialRes.status}`
            : `${WORKSPACES_ENDPOINT}: ${workspacesRes.status}`,
        );
        return;
      }
      const credential = (await credentialRes.json()) as { entries: OpenApiConfiguredProject[] };
      const workspaces = (await workspacesRes.json()) as WorkspacesResponse;
      if (cancelRef.current) return;
      openManagementPanel.init(selectOpenManagementProjects(workspaces.workspaces, credential.entries), cwd);
    } catch (error) {
      if (cancelRef.current) return;
      openManagementPanel.failLoad(error instanceof Error ? error.message : WORKSPACES_ENDPOINT);
    }
  }, [cwd]);

  useEffect(() => {
    void reload();
    return () => {
      cancelRef.current = true;
    };
  }, [reload]);

  return (
    <MainViewMasterDetail
      containerRef={containerRef}
      titleKey={null}
      onBack={null}
      list={
        <ProjectList
          onRetry={() => {
            void reload();
          }}
        />
      }
      detail={(onBack) => <ProjectDetail onBack={onBack} />}
      hasDetail={selectedCwd !== null}
      onClearDetail={() => openManagementPanel.clearSelection()}
      onExit={onExit}
      visible={visible}
      focusKey={selectedCwd ?? ""}
    />
  );
}
