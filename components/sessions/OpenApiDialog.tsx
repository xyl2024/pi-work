"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/hooks/useI18n";
import { copyText } from "@/lib/client/clipboard";
import { listToolsForCwd } from "@/lib/client/agent-client";
import { fetchSchedulerModelMeta } from "@/lib/client/scheduler-io";
import {
  createOpenApiCredentialsStore,
  curlExample,
  openApiHttpAdapter,
  useOpenApiCredentialsState,
} from "@/lib/client/open-api-credentials-store";
import {
  DEFAULT_OPEN_API_EXECUTION_CONFIG,
  type OpenApiExecutionConfig,
} from "@/lib/shared/open-api-execution-config";
import type { BackgroundPermissionMode } from "@/lib/shared/permission-mode";
import type { ToolInfo, ToolSelection } from "@/lib/shared/types";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";
import {
  ExecutionModelSelect,
  ExecutionPermissionModeSelect,
  ExecutionThinkingSelect,
  ExecutionToolsSelect,
} from "@/components/execution-config/ExecutionConfigControls";

const example = curlExample();

interface ConfigDraft {
  provider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
  toolSelection: ToolSelection;
  permissionMode: BackgroundPermissionMode;
}

function draftFromConfig(config: OpenApiExecutionConfig): ConfigDraft {
  return {
    provider: config.model?.provider ?? null,
    modelId: config.model?.modelId ?? null,
    thinkingLevel: config.thinkingLevel,
    toolSelection: config.toolNames ?? "all",
    permissionMode: config.permissionMode,
  };
}

function configFromDraft(draft: ConfigDraft): OpenApiExecutionConfig {
  return {
    model: draft.provider && draft.modelId ? { provider: draft.provider, modelId: draft.modelId } : null,
    toolNames: draft.toolSelection === "all" ? null : draft.toolSelection,
    permissionMode: draft.permissionMode,
    thinkingLevel: draft.thinkingLevel,
  };
}

export function OpenApiDialog({
  cwd,
  onClose,
}: {
  cwd: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [store] = useState(() => createOpenApiCredentialsStore(openApiHttpAdapter));
  const state = useOpenApiCredentialsState(store);
  const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);

  const savedConfig = state.entry?.executionConfig ?? null;
  const [draft, setDraft] = useState<ConfigDraft>(() => draftFromConfig(DEFAULT_OPEN_API_EXECUTION_CONFIG));
  const [meta, setMeta] = useState<SchedulerModelMeta | null>(null);
  const [availableTools, setAvailableTools] = useState<ToolInfo[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [customExpanded, setCustomExpanded] = useState(false);

  useEffect(() => {
    setPortalEl(document.body);
  }, []);

  useEffect(() => {
    store.load(cwd);
  }, [store, cwd]);

  useEffect(() => {
    if (state.phase !== "ready") return;
    setDraft(draftFromConfig(savedConfig ?? DEFAULT_OPEN_API_EXECUTION_CONFIG));
  }, [state.phase, savedConfig]);

  useEffect(() => {
    let cancelled = false;
    void fetchSchedulerModelMeta()
      .then((data) => {
        if (!cancelled) setMeta(data);
      })
      .catch(() => {
        if (!cancelled) setMeta(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setToolsLoading(true);
    setToolsError(null);
    listToolsForCwd(cwd)
      .then((tools) => {
        if (!cancelled) setAvailableTools(tools);
      })
      .catch((error) => {
        if (!cancelled) setToolsError(error instanceof Error ? error.message : t("Failed to load tools"));
      })
      .finally(() => {
        if (!cancelled) setToolsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, t]);

  const updateDraft = (partial: Partial<ConfigDraft>) => {
    setDraft((prev) => ({ ...prev, ...partial }));
  };

  if (!portalEl) return null;

  const enabled = state.entry?.enabled === true;

  const copy = async (kind: "token" | "example", text: string) => {
    try {
      await copyText(text);
      store.markCopied(kind);
    } catch {
    }
  };

  const configSection = (
    <>
      <div style={{ borderTop: "1px solid var(--border)", margin: "2px 0" }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <ExecutionModelSelect
          value={{ provider: draft.provider, modelId: draft.modelId, thinkingLevel: draft.thinkingLevel }}
          meta={meta}
          onChange={(change) =>
            updateDraft({
              provider: change.provider,
              modelId: change.modelId,
              ...(change.thinkingLevel !== undefined ? { thinkingLevel: change.thinkingLevel } : {}),
            })
          }
        />
        <ExecutionThinkingSelect
          value={{ provider: draft.provider, modelId: draft.modelId, thinkingLevel: draft.thinkingLevel }}
          meta={meta}
          onChange={(level) => updateDraft({ thinkingLevel: level })}
        />
        <ExecutionToolsSelect
          toolSelection={draft.toolSelection}
          availableTools={availableTools}
          toolsLoading={toolsLoading}
          toolsError={toolsError}
          customExpanded={customExpanded}
          onToggleCustomExpanded={() => setCustomExpanded((value) => !value)}
          onRetry={async () => {
            setToolsLoading(true);
            setToolsError(null);
            try {
              setAvailableTools(await listToolsForCwd(cwd));
            } catch (error) {
              setToolsError(error instanceof Error ? error.message : t("Failed to load tools"));
            } finally {
              setToolsLoading(false);
            }
          }}
          onChange={(selection) => updateDraft({ toolSelection: selection })}
        />
        <ExecutionPermissionModeSelect
          value={draft.permissionMode}
          onChange={(mode) => updateDraft({ permissionMode: mode })}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={state.busy}
              onClick={() => { void store.saveConfig(configFromDraft(draft)); }}
              style={{
                padding: "6px 14px",
                background: "var(--accent)",
                border: "none",
                borderRadius: "var(--radius-sm)",
                color: "white",
                fontSize: 12,
                fontWeight: 600,
                cursor: state.busy ? "default" : "pointer",
                opacity: state.busy ? 0.6 : 1,
              }}
            >
              {state.busy ? t("Saving...") : t("Save config")}
            </button>
            <span style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.45 }}>
              {t("Modifying the config ends the current Open API session; the next task starts fresh with the new config.")}
            </span>
          </div>
          {state.configError && (
            <span style={{ color: "var(--error)", fontSize: 12 }}>{state.configError}</span>
          )}
        </div>
      </div>
    </>
  );

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Open API")}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !state.busy) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !state.busy) {
          e.preventDefault();
          onClose();
        }
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
          width: 480,
          maxWidth: "100%",
          boxShadow: "var(--elevation-prominent)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          maxHeight: "calc(100vh - 32px)",
          overflowY: "auto",
        }}
      >
        <div style={{ padding: "14px 16px 10px", display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)", flex: 1 }}>
            {t("Open API")}
          </span>
          <button
            aria-label={t("Close")}
            className="open-api-dialog__close"
            onClick={onClose}
            disabled={state.busy}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              width: 24, height: 24, padding: 0,
              background: "transparent", border: "none",
              color: "var(--text-muted)", cursor: "pointer", borderRadius: "var(--radius-sm)",
            }}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <line x1="3" y1="3" x2="9" y2="9" />
              <line x1="9" y1="3" x2="3" y2="9" />
            </svg>
          </button>
        </div>

        <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
          <span style={{ color: "var(--text-dim)", fontFamily: "var(--font-mono)", fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {cwd}
          </span>

          {state.phase === "error" && (
            <span style={{ color: "var(--error)", fontSize: 12 }}>{t("Something went wrong. Try again.")}</span>
          )}

          {!enabled ? (
            <>
              <span style={{ color: "var(--error)", fontSize: 12 }}>
                {t("Sessions run unattended with every permission granted; a leaked token lets the agent act freely on this machine.")}
              </span>
              <button
                type="button"
                disabled={state.busy}
                onClick={() => { void store.enable(); }}
                className="open-api-dialog__ghost"
                style={{
                  alignSelf: "flex-start",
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
              {configSection}
            </>
          ) : (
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
                  {state.entry?.token}
                </code>
                <SmallButton className="open-api-dialog__ghost" onClick={() => { void copy("token", state.entry?.token ?? ""); }}>
                  {state.copied === "token" ? t("Copied") : t("Copy")}
                </SmallButton>
                <SmallButton className="open-api-dialog__ghost" disabled={state.busy} onClick={() => { void store.reset(); }}>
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
                <SmallButton className="open-api-dialog__ghost" onClick={() => { void copy("example", example); }}>
                  {state.copied === "example" ? t("Copied") : t("Copy example")}
                </SmallButton>
              </div>
              <button
                type="button"
                disabled={state.busy}
                onClick={() => { void store.disable(); }}
                className="open-api-dialog__ghost"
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
              {configSection}
            </>
          )}
        </div>
      </div>
    </div>,
    portalEl,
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
