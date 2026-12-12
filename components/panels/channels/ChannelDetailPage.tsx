"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { SmartImage } from "@/components/ui/SmartImage";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { TrashIcon } from "@/components/ui/icons";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewDangerIconButton } from "@/components/main-view/MainViewDangerIconButton";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";
import { listToolsForCwd } from "@/lib/client/agent-client";
import {
  fetchChannelStatus,
  fetchChannelWorkspaceOptions,
  fetchRecentCwds,
  type ChannelExecutionPatch,
  type ChannelStatusDetail,
} from "@/lib/client/channels-io";
import { useGlobalStatus } from "@/lib/client/status-stream-hooks";
import { channelWorkerHealthView, type ChannelWorkerHealthView } from "@/lib/shared/channels-health";
import { fetchSchedulerModelMeta } from "@/lib/client/scheduler-io";
import type { SchedulerModelMeta } from "@/lib/shared/scheduler";
import type { ToolInfo } from "@/lib/shared/types";
import {
  refreshLoginQr,
  removeChannel,
  saveChannelRename,
  selectChannelsDraftState,
  setChannelExecution,
  setChannelRenameDraft,
  setLoginCode,
  startLogin,
  submitLoginCode,
  toggleChannelEnabled,
  useChannelsPanel,
} from "@/lib/client/channels-panel";
import { loginPhaseLabelKey } from "@/lib/shared/channels-login";
import { mergeChannelWorkspaceChoices } from "@/lib/shared/channels-workspace-options";
import { ChannelActivityFeed } from "@/components/channels/ChannelActivityFeed";
import { ChannelExecutionConfig } from "./ChannelExecutionConfig";
import { channelStatusLabelKey } from "./channelStatus";

function fmtAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return `${Math.floor(s)}s`;
  const m = s / 60;
  if (m < 60) return `${Math.floor(m)}m`;
  return `${(m / 60).toFixed(1)}h`;
}

function retryIn(retryInMs: number | null): string {
  if (retryInMs == null) return "0s";
  return retryInMs >= 1000 ? `${Math.round(retryInMs / 1000)}s` : `${Math.round(retryInMs)}ms`;
}

const sectionStyle = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
  padding: 12,
  borderRadius: "var(--radius-sm)",
  background: "var(--bg)",
} as const;

const primaryButtonStyle = {
  padding: "5px 12px",
  background: "var(--accent)",
  color: "#fff",
  border: "none",
  borderRadius: "var(--radius-sm)",
  fontSize: 12,
  fontWeight: 600,
  fontFamily: "inherit",
} as const;

const ghostButtonStyle = {
  padding: "5px 12px",
  background: "transparent",
  color: "var(--text-muted)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-sm)",
  fontSize: 12,
  fontFamily: "inherit",
} as const;

export function ChannelDetailPage({ channelId, onBack }: { channelId: string; onBack?: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const { view } = useChannelsPanel();
  const { channels, busy, login: loginState, renameDraft, renameSaving, renameError } = view;
  const channel = channels.find((item) => item.id === channelId) ?? null;
  const login = loginState.channelId === channelId ? loginState : null;
  const draft = selectChannelsDraftState(view);
  const pushedChannels = useGlobalStatus()?.channels;

  const [recentCwds, setRecentCwds] = useState<string[]>([]);
  const [allowedRoots, setAllowedRoots] = useState<string[]>([]);
  const [status, setStatus] = useState<ChannelStatusDetail | null>(null);
  const [modelMeta, setModelMeta] = useState<SchedulerModelMeta | null>(null);
  const [availableTools, setAvailableTools] = useState<ToolInfo[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [toolsError, setToolsError] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await fetchChannelStatus(channelId));
    } catch {}
  }, [channelId]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    void fetchRecentCwds().then(setRecentCwds);
  }, []);

  useEffect(() => {
    void fetchChannelWorkspaceOptions().then(setAllowedRoots);
  }, []);

  useEffect(() => {
    void fetchSchedulerModelMeta()
      .then(setModelMeta)
      .catch(() => {});
  }, []);

  const workspaceId = channel?.workspaceId ?? null;
  const loadTools = useCallback(async () => {
    if (!workspaceId) {
      setAvailableTools([]);
      return;
    }
    setToolsLoading(true);
    setToolsError(null);
    try {
      setAvailableTools(await listToolsForCwd(workspaceId));
    } catch (error) {
      setToolsError(error instanceof Error ? error.message : t("Failed to load tools"));
    } finally {
      setToolsLoading(false);
    }
  }, [workspaceId, t]);

  useEffect(() => {
    void loadTools();
  }, [loadTools]);

  const loginPhase = loginState.channelId === channelId ? loginState.phase : null;
  useEffect(() => {
    if (loginPhase === "confirmed") {
      toast.show({ kind: "success", message: t("channels.connected") });
      void refreshStatus();
    } else if (loginPhase === "already_bound") {
      toast.show({ kind: "error", message: t("channels.alreadyBound") });
    }
  }, [loginPhase, refreshStatus, toast, t]);

  const workspaceChoices = mergeChannelWorkspaceChoices({
    current: channel?.workspaceId ?? null,
    allowedRoots,
    recentCwds,
  });

  const submitRename = useCallback(async () => {
    if (!channel) return;
    const result = await saveChannelRename();
    if (result.ok) toast.show({ kind: "success", message: t("channels.renamed") });
  }, [channel, toast, t]);

  const saveExecution = useCallback(
    async (patch: ChannelExecutionPatch) => {
      if (!channel) return;
      const result = await setChannelExecution(channel.id, patch);
      if (!result.ok) {
        toast.show({ kind: "error", message: result.error ?? t("channels.operationFailed") });
        return;
      }
      if (patch.workspaceId) {
        void refreshStatus();
        toast.show({ kind: "info", message: t("channels.workspaceSwitched") });
      }
    },
    [channel, refreshStatus, toast, t],
  );

  const startScan = useCallback(async () => {
    if (!channel) return;
    const result = await startLogin(channel.id);
    if (!result.ok && result.error) toast.show({ kind: "error", message: t("channels.loginFailed") });
  }, [channel, toast, t]);

  const submitCode = useCallback(async () => {
    const result = await submitLoginCode();
    if (!result.ok && result.error) toast.show({ kind: "error", message: t("channels.operationFailed") });
  }, [toast, t]);

  const deleteChannel = useCallback(async () => {
    if (!channel) return;
    const ok = await confirm({
      title: t("channels.delete"),
      description: t("channels.deleteChannelConfirm", { name: channel.name }),
      confirmLabel: t("channels.confirm"),
      destructive: true,
    });
    if (!ok) return;
    const result = await removeChannel(channel.id);
    if (!result.ok) {
      toast.show({ kind: "error", message: t("channels.operationFailed") });
      return;
    }
    toast.show({ kind: "info", message: t("Channel deleted") });
  }, [channel, confirm, toast, t]);

  if (!channel) {
    return (
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--text-muted)",
          fontSize: 12,
        }}
      >
        {t("channels.unavailable")}
      </div>
    );
  }

  const userId = status?.userId ?? channel.userId;
  const pulse = pushedChannels?.live.find((item) => item.id === channelId) ?? null;
  const workspaceBroken = (pulse ? pulse.workspaceAvailable : status?.workspaceAvailable) === false;
  const health: ChannelWorkerHealthView | null = pulse
    ? channelWorkerHealthView(pulse.health, Date.now())
    : (status?.health ?? null);
  const healthLines = [
    (pulse ? pulse.monitorRunning : status?.monitorRunning) ? t("channels.statusLive") : t("channels.statusIdle"),
    health?.lastPollAt
      ? `${t("channels.healthLastPoll")} ${t("channels.healthAgo", { s: fmtAgo(health.lastPollAt) })}`
      : `${t("channels.healthLastPoll")} —`,
    t("channels.healthFailures", { n: health?.consecutiveFailures ?? 0 }),
    t("channels.healthNextRetry", {
      s: health?.backingOff && health.retryInMs != null ? retryIn(health.retryInMs) : "—",
    }),
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <MainViewDetailHeader
        title={channel.name}
        onBack={onBack ?? null}
        badge={
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "var(--space-1)",
              fontSize: "var(--fs-11)",
              color: "var(--text-muted)",
            }}
          >
            {t(channelStatusLabelKey(channel.status))}
            {draft.renameDirty && <span style={{ color: "var(--accent)" }}>{t("Unsaved")}</span>}
          </span>
        }
        actions={
          <>
            {channel.status === "connected" || channel.status === "disabled" ? (
              <ToggleSwitch
                size="sm"
                on={channel.status !== "disabled"}
                disabled={busy}
                label={channel.status === "disabled" ? t("channels.enable") : t("channels.disable")}
                onChange={(enabled) => void toggleChannelEnabled(channel.id, enabled)}
              />
            ) : null}
            <MainViewDangerIconButton
              label={t("channels.delete")}
              icon={<TrashIcon width={12} height={12} />}
              disabled={busy}
              onClick={() => void deleteChannel()}
            />
          </>
        }
      />

      <div
        data-scroll-side
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: "0 16px 18px",
        }}
      >
        <section style={sectionStyle}>
          <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "6px 12px", fontSize: 12 }}>
            <span style={{ color: "var(--text-muted)" }}>{t("channels.boundUser")}</span>
            <code
              style={{
                fontFamily: "var(--font-mono)",
                color: "var(--text)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {userId ?? t("channels.notScanned")}
            </code>
          </div>
        </section>

        <section style={sectionStyle}>
          <label style={{ fontSize: 12, color: "var(--text-muted)" }} htmlFor="channel-rename">
            {t("channels.rename")}
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              id="channel-rename"
              value={renameDraft ?? channel.name}
              onChange={(e) => setChannelRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && draft.renameDirty) void submitRename();
              }}
              maxLength={50}
              placeholder={t("channels.channelName")}
              style={{
                flex: 1,
                minWidth: 0,
                padding: "5px 8px",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-sm)",
                background: "var(--bg)",
                color: "var(--text)",
                fontSize: 13,
                fontFamily: "inherit",
              }}
            />
          </div>
        </section>

        <section style={sectionStyle}>
          <ChannelExecutionConfig
            channel={channel}
            modelMeta={modelMeta}
            availableTools={availableTools}
            toolsLoading={toolsLoading}
            toolsError={toolsError}
            workspaceCwds={workspaceChoices}
            workspaceBroken={workspaceBroken}
            onRetryTools={loadTools}
            onChange={(patch) => void saveExecution(patch)}
          />
        </section>

        <section style={{ ...sectionStyle, alignItems: "center" }}>
          {(channel.status === "pending" || channel.status === "expired") && (
            <button
              type="button"
              onClick={() => void startScan()}
              disabled={busy}
              style={{ ...primaryButtonStyle, cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.6 : 1 }}
            >
              {t("channels.scanToConnect")}
            </button>
          )}
          {channel.status === "connected" && (
            <button
              type="button"
              onClick={() => void startScan()}
              disabled={busy}
              style={{ ...ghostButtonStyle, cursor: busy ? "not-allowed" : "pointer" }}
            >
              {t("channels.rescan")}
            </button>
          )}
          {login && login.sessionKey && (
            <>
              {login.qrDataUrl && (
                <div
                  style={{
                    padding: 10,
                    background: "#fff",
                    borderRadius: "var(--radius-sm)",
                    border: "1px solid var(--border)",
                    maxWidth: "100%",
                    boxSizing: "border-box",
                  }}
                >
                  <SmartImage
                    src={login.qrDataUrl}
                    alt=""
                    width={224}
                    height={224}
                    style={{ display: "block", width: 224, maxWidth: "100%", height: "auto" }}
                  />
                </div>
              )}
              <p style={{ fontSize: 12, color: "var(--text-muted)", margin: 0, lineHeight: 1.5, textAlign: "center" }}>
                {t("channels.scanHint")}
              </p>
              {login.qrUrl && (
                <a
                  href={login.qrUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    fontSize: 11,
                    color: "var(--accent)",
                    fontFamily: "var(--font-mono)",
                    wordBreak: "break-all",
                    textAlign: "center",
                  }}
                >
                  {login.qrUrl}
                </a>
              )}
              {login.phase && (
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text)",
                    padding: "4px 10px",
                    background: "var(--bg-hover)",
                    borderRadius: "var(--radius-xs)",
                    textAlign: "center",
                    maxWidth: "100%",
                  }}
                >
                  {t(loginPhaseLabelKey(login.phase))}
                  {login.phaseMessage ? ` — ${t(login.phaseMessage)}` : ""}
                </div>
              )}
              {login.phase === "verifying" && (
                <div
                  style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}
                >
                  <input
                    type="text"
                    value={login.code}
                    onChange={(e) => setLoginCode(e.target.value)}
                    placeholder={t("channels.pairingCode")}
                    autoFocus
                    inputMode="numeric"
                    style={{
                      width: 140,
                      height: 28,
                      padding: "4px 8px",
                      background: "var(--bg)",
                      border: "1px solid var(--border)",
                      borderRadius: "var(--radius-xs)",
                      color: "var(--text)",
                      fontSize: 13,
                      fontFamily: "var(--font-mono)",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => void submitCode()}
                    disabled={login.busy || !login.code.trim()}
                    style={{
                      padding: "4px 12px",
                      background: "var(--accent)",
                      color: "#fff",
                      border: "none",
                      borderRadius: "var(--radius-xs)",
                      fontSize: 12,
                      cursor: login.busy || !login.code.trim() ? "not-allowed" : "pointer",
                      opacity: login.busy || !login.code.trim() ? 0.5 : 1,
                      fontFamily: "inherit",
                    }}
                  >
                    {t("channels.submit")}
                  </button>
                </div>
              )}
              {(login.phase === "expired" || login.phase === "error" || login.phase === "verify_blocked") && (
                <button
                  type="button"
                  onClick={() => refreshLoginQr(channel.id)}
                  disabled={login.busy}
                  style={{ ...ghostButtonStyle, cursor: login.busy ? "not-allowed" : "pointer" }}
                >
                  {t("channels.refreshQr")}
                </button>
              )}
            </>
          )}
        </section>

        <section style={sectionStyle}>
          {healthLines.map((line, index) => (
            <div key={index} style={{ fontSize: 12, color: index === 0 ? "var(--text)" : "var(--text-muted)" }}>
              {line}
            </div>
          ))}
        </section>

        <ChannelActivityFeed activity={pulse?.activity ?? []} />
      </div>

      <MainViewSaveBar
        state={{
          dirty: draft.renameDirty,
          saving: renameSaving,
          saveError: renameError,
          blocked: false,
        }}
        onRetry={() => void submitRename()}
        actions={
          draft.renameDirty || renameSaving || renameError !== null ? (
            <MainViewPrimaryButton onClick={() => void submitRename()} disabled={renameSaving}>
              {t("channels.save")}
            </MainViewPrimaryButton>
          ) : null
        }
      />
    </div>
  );
}
