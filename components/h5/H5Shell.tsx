"use client";

import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { ShellLayout } from "@/components/app-shell/ShellLayout";
import { ShellStatusBar } from "@/components/app-shell/ShellStatusBar";
import { FileAccessProvider } from "@/components/files/FileAccessProvider";
import { H5RightPanel } from "@/components/h5/H5RightPanel";
import { H5Unavailable } from "@/components/h5/H5Unavailable";
import { H5StateNotice, type H5StateNoticeAction } from "@/components/h5/H5StateNotice";
import { RightBarColumn } from "@/components/panels/right-bar/RightBarColumn";
import type { RightBarCtx } from "@/components/panels/right-bar/desc";
import { SessionSidebar } from "@/components/sessions/SessionSidebar";
import { ICONS } from "@/components/ui/icons";
import { useH5SessionSource } from "@/hooks/useH5SessionSource";
import { useH5StatusBar } from "@/hooks/useH5StatusBar";
import { useH5NarrowLayout } from "@/hooks/useH5NarrowLayout";
import { useI18n } from "@/hooks/useI18n";
import { useSessionSourceState } from "@/hooks/useSessionSource";
import { createH5FileAccess } from "@/lib/client/h5-file-access";
import { renameH5Session } from "@/lib/client/h5-session-actions";
import { createH5SessionListSource } from "@/lib/client/h5-session-list-source";
import { readH5InstanceId, registerH5Presence, releaseH5Presence } from "@/lib/client/h5-instance";
import { h5PanelAccess, h5PanelOpenable, h5RightBarConfig } from "@/lib/shared/h5-panel";
import { createPanelTabsState, panelTabsReducer, selectActiveTab, type PanelViewKind } from "@/lib/shared/panelTabs";
import {
  deriveH5ShellConfig,
  h5ActionEnabled,
  h5ShellHasRegion,
  h5ShellSidebarInitiallyOpen,
  type H5ShellConfig,
} from "@/lib/shared/h5-shell-layout";
import { h5BlockageCopy, h5NoticeCopy, type H5Blockage, type H5PresenceStatus } from "@/lib/shared/h5-blockage";
import type { ShellLayoutState } from "@/lib/shared/shell-layout";
import type { H5Surface } from "@/lib/shared/h5-surface";
import { sessionInfoOf } from "@/lib/shared/session-info";
import type { SessionInfo } from "@/lib/shared/types";

export interface H5ShellProps {
  slug: string;
  cwd: string;
  projectName: string;
  surface: H5Surface;
}

export function H5Shell({ slug, cwd, projectName, surface }: H5ShellProps) {
  const [instanceId, setInstanceId] = useState<string | null>(null);

  useEffect(() => {
    setInstanceId(readH5InstanceId(slug));
  }, [slug]);

  useEffect(() => {
    document.title = projectName || "Pi Work";
  }, [projectName]);

  const config = useMemo(() => deriveH5ShellConfig(surface), [surface]);

  if (!instanceId) return <div style={{ height: "100dvh", background: "var(--bg-app)" }} />;

  return (
    <H5Workspace key={instanceId} slug={slug} cwd={cwd} surface={surface} config={config} instanceId={instanceId} />
  );
}

function H5Workspace({
  slug,
  cwd,
  surface,
  config,
  instanceId,
}: {
  slug: string;
  cwd: string;
  surface: H5Surface;
  config: H5ShellConfig;
  instanceId: string;
}) {
  const { t } = useI18n();
  const layout = config.layout;
  const narrow = useH5NarrowLayout();
  const [presence, setPresence] = useState<H5PresenceStatus>("checking");
  const [sidebarOpen, setSidebarOpen] = useState(() => h5ShellSidebarInitiallyOpen(config, false));
  const [sidebarRefreshKey, setSidebarRefreshKey] = useState(0);
  const source = useH5SessionSource({ slug, instanceId, surface });
  const state = useSessionSourceState(source);
  const statusBar = useH5StatusBar(slug, instanceId, cwd, state.isRunning);
  const sessionListSource = useMemo(() => createH5SessionListSource(slug, cwd), [slug, cwd]);
  const fileAccess = useMemo(() => createH5FileAccess(slug), [slug]);
  const [panelTabs, dispatchPanelTabs] = useReducer(panelTabsReducer, undefined, createPanelTabsState);
  const activePanelTab = selectActiveTab(panelTabs);
  const panelAccess = useMemo(() => h5PanelAccess(config.panelKinds), [config.panelKinds]);
  const rightBarConfig = useMemo(() => h5RightBarConfig(panelAccess), [panelAccess]);

  const openFile = useCallback(
    (filePath: string, fileName: string, line?: number) => {
      dispatchPanelTabs({ type: "open_file", path: filePath, label: fileName, line });
      if (narrow) setSidebarOpen(false);
    },
    [narrow],
  );

  const togglePanel = useCallback(
    (kind: PanelViewKind) => {
      if (!h5PanelOpenable(config.panelKinds, kind)) return;
      dispatchPanelTabs({ type: "toggle", kind });
    },
    [config.panelKinds],
  );

  useEffect(() => {
    if (panelTabs.mode === "closed") return;
    if (activePanelTab === null) return;
    if (h5PanelOpenable(config.panelKinds, activePanelTab.kind)) return;
    dispatchPanelTabs({ type: "set_mode", mode: "closed" });
  }, [panelTabs.mode, activePanelTab, config.panelKinds]);

  useEffect(() => {
    setSidebarOpen(sidebarOpenAllowed(config, narrow));
  }, [narrow, config]);

  const register = useCallback(() => {
    setPresence("checking");
    void registerH5Presence(slug, instanceId).then(setPresence);
  }, [slug, instanceId]);

  useEffect(() => {
    const release = () => {
      source.denyPendingPermission();
      releaseH5Presence(slug, instanceId);
    };
    window.addEventListener("pagehide", release);
    register();
    return () => {
      window.removeEventListener("pagehide", release);
      source.denyPendingPermission();
      releaseH5Presence(slug, instanceId);
    };
  }, [slug, instanceId, register, source]);

  useEffect(() => {
    setSidebarRefreshKey((value) => value + 1);
  }, [state.sessionId, state.isRunning]);

  const sessionInfo: SessionInfo | null = state.sessionId
    ? sessionInfoOf(state.sessionId, cwd, {
        messageCount: state.messages.length,
        running: state.isRunning,
      })
    : null;

  const sessionActions = useMemo(
    () => ({
      rename: config.sidebar.canRenameSession,
      delete: config.sidebar.canDeleteSession,
      renameSession: (sessionId: string, name: string) => renameH5Session(slug, sessionId, name),
    }),
    [config.sidebar, slug],
  );

  const selectSession = useCallback(
    (session: SessionInfo) => {
      void source.switchSession(session.id);
      if (narrow) setSidebarOpen(false);
    },
    [narrow, source],
  );

  const dismissBlockage = useCallback(
    (exit: "back_to_list" | "retry") => {
      source.dismissBlockage();
      if (exit === "retry") {
        void source.reload();
        return;
      }
      if (narrow) setSidebarOpen(true);
    },
    [narrow, source],
  );

  const blockageActions = (value: H5Blockage): H5StateNoticeAction[] =>
    value.exits.map((exit) =>
      exit === "retry"
        ? { label: t("Retry"), onClick: () => dismissBlockage("retry") }
        : { label: t("Back to the list"), onClick: () => dismissBlockage("back_to_list") },
    );

  const createSession = useCallback(() => {
    void source.createSession();
    if (narrow) setSidebarOpen(false);
  }, [narrow, source]);

  const shellState: ShellLayoutState = {
    sidebarOpen,
    chatCollapsed: false,
    mainViewCollapsed: true,
    terminalOpen: false,
    terminalFullscreen: false,
    terminalHeight: layout.sizes.defaultTerminalHeight,
    rightPanelMode: panelTabs.mode,
  };

  const blockage = source.blockage();
  const noticeKind = source.notice();

  if (presence === "unavailable") return <H5Unavailable />;
  if (presence === "checking") return <div style={{ height: "100dvh", background: "var(--bg-app)" }} />;
  if (presence === "busy") {
    return (
      <H5StateNotice
        title={t("Too many pages are open")}
        detail={t("This link allows a few pages at a time. Try again in a moment.")}
        actions={[{ label: t("Retry"), onClick: register }]}
      />
    );
  }

  const rightBarCtx: RightBarCtx = {
    rightPanelState: panelTabs.mode,
    activeTabKind: activePanelTab?.kind ?? null,
    selectedSessionId: state.sessionId,
    selectedCwd: cwd,
    t,
    toggleRightPanel: () =>
      dispatchPanelTabs({ type: "set_mode", mode: panelTabs.mode === "closed" ? "normal" : "closed" }),
    togglePanel,
  };

  const toggleSidebar = (
    <button
      type="button"
      onClick={() => setSidebarOpen(true)}
      aria-label={t("Show sidebar")}
      style={{
        position: "absolute",
        top: 8,
        left: 8,
        zIndex: 40,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 28,
        height: 28,
        padding: 0,
        border: "1px solid var(--panel-border)",
        borderRadius: "var(--radius-sm)",
        background: "var(--bg)",
        color: "var(--text-muted)",
        cursor: "pointer",
      }}
    >
      <ICONS.sidebar size={14} />
    </button>
  );

  return (
    <FileAccessProvider access={fileAccess}>
      <div data-h5-shell style={{ display: "contents" }}>
        <ShellLayout
          layout={layout}
          mode="wide"
          overlay={narrow}
          state={shellState}
          onCloseSidebar={() => setSidebarOpen(false)}
          onTerminalDragStart={() => {}}
          slots={{
            sidebar: (
              <SessionSidebar
                selectedSession={sessionInfo}
                selectedSessionId={state.sessionId}
                onSelectSession={selectSession}
                refreshKey={sidebarRefreshKey}
                onNewSession={createSession}
                selectedCwd={cwd}
                sessionListSource={sessionListSource}
                scope={{ cwd, sources: config.sidebar.sources }}
                sessionActions={sessionActions}
                onOpenFile={openFile}
                explorerCwd="/"
                activeFilePath={activePanelTab?.kind === "file" ? activePanelTab.params.path : null}
              />
            ),
            chat: (
              <div style={{ position: "relative", height: "100%", minHeight: 0, display: "flex" }}>
                {!sidebarOpen && h5ShellHasRegion(config, "sidebar") && toggleSidebar}
                <div style={{ position: "relative", flex: 1, minWidth: 0, minHeight: 0 }}>
                  <ChatWindow
                    source={source}
                    session={sessionInfo}
                    newSessionCwd={state.isNew ? cwd : null}
                    onOpenSession={(sessionId) => void source.switchSession(sessionId)}
                    cwd={cwd}
                    attachFiles={h5ActionEnabled(config, "attachFiles")}
                    voiceInputEnabled={h5ActionEnabled(config, "voiceInput")}
                    slashMenu={h5ActionEnabled(config, "slashMenu")}
                    dragDrop={h5ActionEnabled(config, "dragDrop")}
                    notifyChannels={false}
                    permissionCard
                    askUserQuestionsCards={false}
                  />
                  {noticeKind && (
                    <button
                      type="button"
                      onClick={() => source.dismissNotice()}
                      style={{
                        position: "absolute",
                        left: 12,
                        right: 12,
                        top: 12,
                        zIndex: 60,
                        margin: "0 auto",
                        maxWidth: 520,
                        padding: "6px 10px",
                        border: "1px solid var(--panel-border)",
                        borderRadius: "var(--radius-sm)",
                        background: "var(--bg-panel)",
                        boxShadow: "var(--elevation-1)",
                        color: "var(--text-muted)",
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      {t(h5NoticeCopy(noticeKind))}
                    </button>
                  )}
                  {blockage && (
                    <H5StateNotice
                      overlay
                      title={t(h5BlockageCopy(blockage.kind).title)}
                      detail={t(h5BlockageCopy(blockage.kind).detail)}
                      actions={blockageActions(blockage)}
                    />
                  )}
                </div>
              </div>
            ),
            mainView: null,
            terminal: null,
            rightPanel: h5ShellHasRegion(config, "rightPanel") ? (
              <H5RightPanel
                slug={slug}
                cwd={cwd}
                tab={activePanelTab}
                onClose={() => dispatchPanelTabs({ type: "set_mode", mode: "closed" })}
              />
            ) : null,
            statusBar: (
              <ShellStatusBar
                sizes={layout.sizes}
                statusBar={statusBar}
                items={config.statusBarItems}
                terminalOpen={false}
                onOpenGitDiff={() => togglePanel("gitDiff")}
              />
            ),
            rightBar: h5ShellHasRegion(config, "rightBar") ? (
              <RightBarColumn cfg={rightBarConfig} ctx={rightBarCtx} />
            ) : null,
          }}
        />
      </div>
    </FileAccessProvider>
  );
}

function sidebarOpenAllowed(config: H5ShellConfig, narrow: boolean): boolean {
  if (!h5ShellHasRegion(config, "sidebar")) return false;
  return h5ShellSidebarInitiallyOpen(config, narrow);
}
