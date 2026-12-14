"use client";

import {
  useState,
  useCallback,
  useMemo,
  useRef,
  useEffect,
  useReducer,
  memo,
  type RefObject,
  type ReactNode,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSessionUiState, useSessionLeafChange } from "@/hooks/sessionUiStore";
import { useDesktopSessionSource } from "@/lib/client/desktop-session-source";
import { initCwdList } from "@/hooks/cwdListStore";
import { SessionSidebar } from "../sessions/SessionSidebar";
import { createUsageCommandController, type UsageCommandController } from "@/lib/client/usage-command";
import type { SlashResource } from "@/lib/shared/slash-commands";
import { ChatWindow } from "../chat/ChatWindow";
import { TextSelectionToolbar } from "../chat/text-selection-toolbar";
import { TranslateBubble } from "../chat/translate-bubble";
import { useTextSelection } from "@/hooks/useTextSelection";
import { SessionTabBar } from "../sessions/SessionTabBar";
import { FileViewer } from "../files/FileViewer";
import { TabBar } from "../ui/TabBar";
import { BrowserPanel } from "../panels/BrowserPanel";
import { TranslatePanel } from "../panels/TranslatePanel";
import { TerminalPanel } from "../panels/TerminalPanel";
import { TokensPanel } from "../panels/TokensPanel";
import { DingTalkMainView } from "../panels/DingTalkMainView";
import { LlmAuditPanel } from "../panels/LlmAuditPanel";
import { GitPanel } from "../panels/GitPanel";
import { Tooltip } from "../ui/Tooltip";
import { SettingsModal } from "../settings/SettingsModal";
import { WallpaperLayer } from "../wallpaper/WallpaperLayer";
import { CwdSettingsPanel } from "../cwd-settings/CwdSettingsPanel";
import { closeCwdSettingsPanel, useCwdSettingsPanelTarget } from "@/lib/client/cwd-settings-panel-opener";

import { SchedulerPanel } from "../panels/SchedulerPanel";
import { ChannelsMainView } from "../panels/ChannelsMainView";
import { ConversationTreePanel } from "../sessions/ConversationTreePanel";
import { ModelsConfigPanel } from "../panels/ModelsConfigPanel";
import { ContextInsightPanel } from "../panels/ContextInsightPanel";
import { SkillsPanel } from "../panels/SkillsPanel";
import { OpenManagementPanel } from "../panels/OpenManagementPanel";
import { McpPanel } from "../panels/mcp/McpPanel";
import { MemoryPanel } from "../panels/memory/MemoryPanel";
import type { SessionTreeNode } from "@/lib/shared/types";
import { CommandPalette } from "./CommandPalette";
import { CwdPicker } from "../sessions/CwdPicker";
import { useI18n } from "@/hooks/useI18n";
import { useTheme } from "@/hooks/useTheme";
import { useDisableDefaultTab } from "@/hooks/useDisableDefaultTab";
import { useExternalLinks } from "@/hooks/useExternalLinks";
import { MorphToggleIcon } from "../ui/MorphToggleIcon";
import { MENU, PANEL_LEFT } from "@/lib/client/icon-paths";
import { ExpandLeftIcon } from "../panels/right-bar/icons";
import { ExpandRightIcon } from "../ui/animated-icons";
import { useToast } from "../ui/Toast";
import { useContextMenu, type ContextMenuItem } from "../ui/ContextMenu";
import { ICONS } from "../ui/icons";
import type { SessionInfo, SessionSearchResult } from "@/lib/shared/types";
import { getRelativeFilePath } from "@/lib/shared/file-paths";
import { copyText as copyToClipboard } from "@/lib/client/clipboard";
import { downloadFile } from "@/lib/client/file-download";
import { isRightBarButtonVisible } from "@/lib/shared/right-bar";
import { canFocusChatInput } from "@/lib/shared/chat-shortcuts";
import {
  createPanelTabsState,
  panelButtonIdForKind,
  panelTabsReducer,
  selectActiveKind,
  selectActiveTab,
  selectCanExpand,
  selectOpenCount,
  type PanelMode,
  type PanelViewKind,
} from "@/lib/shared/panelTabs";
import { useEnsureSettings } from "@/hooks/settingsStore";
import {
  createMainViewState,
  mainViewReducer,
  selectMainViewKind,
  selectToggleExits,
  type MainViewKind,
} from "@/lib/shared/mainView";
import { hiddenMainViewKinds } from "@/lib/shared/main-view-visibility";
import type { ChatInputHandle } from "../chat/ChatInput";
import { buildCommands, type Command, type CommandContext } from "@/lib/client/commands";
import { setPanelViewOpener } from "@/lib/client/panel-view-opener";
import { setBrowserPanelLoader } from "@/lib/client/browser-panel-opener";
import { useExplorerReveal } from "@/lib/client/explorer-reveal";
import { loadBrowserUrl } from "@/lib/client/browser-panel-store";
import { useAgentControls } from "@/hooks/sessionUiStore";
import { RightBarColumn } from "../panels/right-bar/RightBarColumn";
import { PANEL_COMMAND_ICON_BY_KIND, type RightBarCtx } from "../panels/right-bar/desc";
import { MAIN_VIEW_COMMAND_ICON_BY_KIND } from "@/lib/client/main-view-icons";
import { renderMainViewBadges } from "@/lib/client/main-view-badges";
import { markSchedulerSeen } from "@/lib/client/scheduler-unread";
import { requestMainViewLeave, setMainViewLeaveConfirm } from "@/lib/client/main-view-leave";
import type { MainViewLeaveIntent } from "@/lib/shared/main-view-leave";
import { subscribeModelsConfigSaved } from "@/lib/client/models-config-io";
import {
  SHELL_DESKTOP_LAYOUT,
  clampTerminalHeight,
  resolveTerminalHeight,
  sidebarInitiallyOpen,
  type ShellLayoutState,
} from "@/lib/shared/shell-layout";
import { ShellLayout } from "./ShellLayout";
import { NarrowBottomBar } from "./NarrowBottomBar";
import { NarrowTopBar } from "./NarrowTopBar";
import { ShellStatusBar, type ShellStatusBarData } from "./ShellStatusBar";
import { useShellNarrowLayout } from "@/hooks/useShellNarrowLayout";
import { useOverlayHistory } from "@/hooks/useOverlayHistory";
import { MainViewPopProvider, type MainViewPopHandler } from "@/components/main-view/MainViewPop";
import type { OverlayLayerId, OverlayOpenState } from "@/lib/shared/overlay-layers";
import { useRunningSessions } from "@/hooks/runningSessionsStore";
import { useCwdStatus, useGlobalStatus } from "@/lib/client/status-stream-hooks";
import { AssistantConversation } from "../assistant/AssistantConversation";
import { useConfirm } from "../ui/ConfirmDialog";
import { usePendingPermissions } from "@/hooks/usePendingPermissions";
import { EMPTY_GIT_SUMMARY } from "@/lib/shared/git-summary";
import type { StatusBarSnapshot } from "@/lib/shared/status-bar-format";
import {
  APP_TITLE,
  createDraftTabId,
  createSessionWorkspaceState,
  getActiveSessionTab,
  getDocumentTitleForTab,
  getSessionTab,
  getSessionTabTitle,
  sessionWorkspaceReducer,
  type SessionTab,
  type SessionTabStatus,
  type SessionWorkspaceState,
} from "@/hooks/sessionWorkspaceStore";

interface PanelBodyCtx {
  rightPanelState: PanelMode;
  selectedSessionId: string | null;
  cwd: string | null;
  onSelectSession: (session: SessionInfo) => void;
  currentModel: { provider: string; modelId: string } | null;
  thinkingLevel: string;
  isStreaming: boolean;
  agentRunning: boolean;
  onConversationTreeCardClick: (cardId: string) => void;
  gitDiffOpenCount: number;
  onExpandGitPanel: () => void;
  openSessionById: (sessionId: string) => void;
  onNewSession: () => void;
  onClosePanelTab: () => void;
}

const PANEL_BODY_BY_KIND: Record<PanelViewKind, (ctx: PanelBodyCtx) => ReactNode> = {
  browser: () => <BrowserPanel />,
  translate: () => <TranslatePanel />,
  llmAudit: (ctx) => <LlmAuditPanel currentSessionId={ctx.selectedSessionId} />,
  context: (ctx) => (
    <ContextInsightPanel sessionId={ctx.selectedSessionId} visible={ctx.rightPanelState !== "closed"} />
  ),
  gitDiff: (ctx) => (
    <GitPanel
      cwd={ctx.cwd}
      openRefreshToken={ctx.gitDiffOpenCount}
      onExpandPanel={ctx.onExpandGitPanel}
      isPanelExpanded={ctx.rightPanelState === "expanded"}
    />
  ),
  conversationTree: (ctx) => (
    <ConversationTreePanel
      isStreaming={ctx.isStreaming}
      agentRunning={ctx.agentRunning}
      onCardClick={(card) => ctx.onConversationTreeCardClick(card.id)}
    />
  ),
};

interface MainViewBodyCtx {
  cwd: string | null;
  selectedSessionId: string | null;
  openSessionById: (sessionId: string) => void;
  onExit: () => void;
  openSettings: () => void;
  visible: boolean;
}

const MAIN_VIEW_BODY_BY_KIND: Record<MainViewKind, (ctx: MainViewBodyCtx) => ReactNode> = {
  scheduler: (ctx) => (
    <SchedulerPanel cwd={ctx.cwd} onOpenSession={ctx.openSessionById} onExit={ctx.onExit} visible={ctx.visible} />
  ),
  modelsConfig: (ctx) => <ModelsConfigPanel onExit={ctx.onExit} visible={ctx.visible} />,
  skills: (ctx) => <SkillsPanel cwd={ctx.cwd} onExit={ctx.onExit} visible={ctx.visible} />,
  channels: (ctx) => <ChannelsMainView onExit={ctx.onExit} visible={ctx.visible} />,
  dingtalk: (ctx) => <DingTalkMainView onExit={ctx.onExit} visible={ctx.visible} />,
  tokens: (ctx) => <TokensPanel onExit={ctx.onExit} visible={ctx.visible} />,
  memory: (ctx) => (
    <MemoryPanel
      cwd={ctx.cwd}
      onExit={ctx.onExit}
      onOpenSettings={ctx.openSettings}
      onOpenSession={ctx.openSessionById}
      visible={ctx.visible}
    />
  ),
  openManagement: (ctx) => <OpenManagementPanel cwd={ctx.cwd} onExit={ctx.onExit} visible={ctx.visible} />,
  mcp: (ctx) => <McpPanel onExit={ctx.onExit} visible={ctx.visible} />,
};

function findDeepestLeafEntryId(entryId: string, roots: SessionTreeNode[]): string | null {
  const byId = new Map<string, SessionTreeNode>();
  const walk = (n: SessionTreeNode): void => {
    byId.set(n.entry.id, n);
    for (const c of n.children) walk(c);
  };
  for (const r of roots) walk(r);
  const start = byId.get(entryId);
  if (!start) return null;
  let deepest: SessionTreeNode = start;
  const stack: SessionTreeNode[] = [start];
  while (stack.length > 0) {
    const node = stack.pop()!;
    deepest = node;
    if (node.children.length > 0) {
      for (let i = node.children.length - 1; i >= 0; i--) {
        stack.push(node.children[i]);
      }
    }
  }
  return deepest.entry.id;
}

interface WorkspaceChatTabProps {
  tab: SessionTab;
  isActive: boolean;
  foreground: boolean;
  registerChatInputRef: (tabId: string, ref: RefObject<ChatInputHandle | null> | null) => void;
  onAgentEnd: (tabId: string) => void;
  onSessionCreated: (tabId: string, session: SessionInfo) => void;
  onSessionInfoLoaded: (tabId: string, session: SessionInfo) => void;
  onFirstAssistantReady: (tabId: string) => void;
  modelsRefreshKey: number;
  scrollToEntryId: string | null;
  onScrollComplete: () => void;
  onNewSessionRequest: (cwdOverride?: string) => void;
  onUsageRequest: () => void;
  usageSendSignal: number;
  takePendingUsageSend: (tabId: string) => string | null;
  restorePendingUsageSend: (tabId: string, prompt: string) => void;
  onOpenSession: (sessionId: string) => void;
  onCwdChange: (cwd: string) => void;
  onRenameCompleted: () => void;
  onSessionNameChange: (tabId: string, name: string) => void;
  onOpenFile: (filePath: string, fileName: string) => void;
  onOpenSkillsPanel: () => void;
  onDraftChange: (tabId: string, draft: { dirty: boolean }) => void;
  onAgentStatusChange: (tabId: string, status: { running: boolean; streaming: boolean; error: string | null }) => void;
  textSelectionEnabled: boolean;
}

function WorkspaceChatTabView({
  tab,
  isActive,
  foreground,
  registerChatInputRef,
  onAgentEnd,
  onSessionCreated,
  onSessionInfoLoaded,
  onFirstAssistantReady,
  modelsRefreshKey,
  scrollToEntryId,
  onScrollComplete,
  onNewSessionRequest,
  onUsageRequest,
  usageSendSignal,
  takePendingUsageSend,
  restorePendingUsageSend,
  onOpenSession,
  onCwdChange,
  onRenameCompleted,
  onSessionNameChange,
  onOpenFile,
  onOpenSkillsPanel,
  onDraftChange,
  onAgentStatusChange,
  textSelectionEnabled,
}: WorkspaceChatTabProps) {
  const chatInputRef = useRef<ChatInputHandle | null>(null);
  const session = tab.kind === "session" ? tab.session : null;
  const newSessionCwd = tab.kind === "draft" ? tab.cwd : null;
  const source = useDesktopSessionSource({
    session,
    newSessionCwd,
    onAgentEnd: () => onAgentEnd(tab.tabId),
    onSessionCreated: (created) => onSessionCreated(tab.tabId, created),
    onFirstAssistantReady: () => onFirstAssistantReady(tab.tabId),
    modelsRefreshKey,
    isActive,
    controllerId: tab.tabId,
    onOpenSession,
    onNewSessionRequest: () => onNewSessionRequest(),
  });

  useEffect(() => {
    registerChatInputRef(tab.tabId, chatInputRef);
    return () => registerChatInputRef(tab.tabId, null);
  }, [registerChatInputRef, tab.tabId]);

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: isActive ? "block" : "none",
        overflow: "hidden",
      }}
    >
      <ChatWindow
        source={source}
        tabId={tab.tabId}
        isActive={isActive}
        foreground={foreground}
        session={session}
        newSessionCwd={newSessionCwd}
        onSessionInfoLoaded={(info) => onSessionInfoLoaded(tab.tabId, info)}
        onFirstAssistantReady={() => onFirstAssistantReady(tab.tabId)}
        chatInputRef={chatInputRef}
        scrollToEntryId={scrollToEntryId}
        onScrollComplete={onScrollComplete}
        onNewSessionRequest={onNewSessionRequest}
        onUsageRequest={onUsageRequest}
        usageSendSignal={usageSendSignal}
        takePendingUsageSend={takePendingUsageSend}
        restorePendingUsageSend={restorePendingUsageSend}
        onOpenSession={onOpenSession}
        cwd={tab.session?.cwd ?? tab.cwd}
        onCwdChange={onCwdChange}
        onRenameCompleted={onRenameCompleted}
        onSessionNameChange={(name) => onSessionNameChange(tab.tabId, name)}
        onOpenFile={onOpenFile}
        onOpenSkillsPanel={onOpenSkillsPanel}
        onDraftChange={(draft) => onDraftChange(tab.tabId, draft)}
        onAgentStatusChange={(status) => onAgentStatusChange(tab.tabId, status)}
        textSelectionEnabled={textSelectionEnabled}
      />
    </div>
  );
}

const WorkspaceChatTab = memo(
  WorkspaceChatTabView,
  (previous, next) =>
    previous.tab === next.tab &&
    previous.isActive === next.isActive &&
    previous.foreground === next.foreground &&
    previous.modelsRefreshKey === next.modelsRefreshKey &&
    previous.scrollToEntryId === next.scrollToEntryId &&
    previous.usageSendSignal === next.usageSendSignal &&
    previous.onOpenSkillsPanel === next.onOpenSkillsPanel &&
    previous.textSelectionEnabled === next.textSelectionEnabled,
);

export function AppShell() {
  const layout = SHELL_DESKTOP_LAYOUT;
  const narrow = useShellNarrowLayout();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t, setLocale } = useI18n();
  const theme = useTheme();
  const toast = useToast();
  useDisableDefaultTab();
  useExternalLinks();
  const cm = useContextMenu();
  const settings = useEnsureSettings();
  const textSelectionEnabled = settings?.text_selection_toolbar.enabled !== false;
  const rightSideBarConfig = settings?.right_side_bar ?? null;
  const assistantSidebarEntryEnabled = settings?.assistant.sidebar_entry === true;
  const hiddenMainViews = useMemo(() => hiddenMainViewKinds(settings?.experimental), [settings?.experimental]);
  const [panelTabsState, dispatchPanelTabs] = useReducer(panelTabsReducer, undefined, createPanelTabsState);
  const panelTabsRef = useRef(panelTabsState);
  panelTabsRef.current = panelTabsState;
  const rightPanelState = panelTabsState.mode;
  const setPanelMode = useCallback((mode: PanelMode) => {
    dispatchPanelTabs({ type: "set_mode", mode });
  }, []);
  const [mainViewState, dispatchMainView] = useReducer(mainViewReducer, undefined, createMainViewState);
  const mainViewRef = useRef(mainViewState);
  mainViewRef.current = mainViewState;
  const activeMainViewKind = selectMainViewKind(mainViewState);
  const schedulerViewed = activeMainViewKind === "scheduler";
  useEffect(() => {
    if (!schedulerViewed) return;
    markSchedulerSeen();
    return () => {
      markSchedulerSeen();
    };
  }, [schedulerViewed]);
  const chatForeground = mainViewState.active === "chat";
  const requestLeaveActiveMainView = useCallback((intent: MainViewLeaveIntent) => {
    const active = mainViewRef.current.active;
    if (active === "chat") return Promise.resolve(true);
    return requestMainViewLeave({ view: active, intent });
  }, []);
  const setMainView = useCallback(
    async (kind: MainViewKind) => {
      const current = mainViewRef.current;
      const panelMode = current.active === "chat" ? panelTabsRef.current.mode : current.returnPanelMode;
      const exits = selectToggleExits(current, kind);
      if (!(await requestLeaveActiveMainView(exits ? "leave_main_view" : "switch_main_view"))) return;
      dispatchMainView({ type: "toggle", kind, panelMode });
      setPanelMode(exits ? panelMode : "closed");
    },
    [requestLeaveActiveMainView, setPanelMode],
  );
  const enterMainView = useCallback(
    async (kind: MainViewKind) => {
      const current = mainViewRef.current;
      const panelMode = current.active === "chat" ? panelTabsRef.current.mode : current.returnPanelMode;
      if (current.active === kind) return;
      if (!(await requestLeaveActiveMainView("switch_main_view"))) return;
      dispatchMainView({ type: "enter", kind, panelMode });
      setPanelMode("closed");
    },
    [requestLeaveActiveMainView, setPanelMode],
  );
  const leaveMainView = useCallback(() => {
    const current = mainViewRef.current;
    if (current.active === "chat") return;
    dispatchMainView({ type: "activate_chat" });
    setPanelMode(current.returnPanelMode);
  }, [setPanelMode]);
  const handleLeaveMainView = useCallback(async () => {
    if (!(await requestLeaveActiveMainView("leave_main_view"))) return;
    leaveMainView();
  }, [leaveMainView, requestLeaveActiveMainView]);
  const openTabs = panelTabsState.tabs;
  const activeFileTabId = panelTabsState.activeId;
  const activePanelTab = selectActiveTab(panelTabsState);
  const activeRightPanelKind = selectActiveKind(panelTabsState);
  const gitDiffOpenCount = selectOpenCount(panelTabsState, "gitDiff");

  useEffect(() => {
    initCwdList();
  }, []);

  const [initialSessionId] = useState<string | null>(() => searchParams.get("session"));
  const [workspace, dispatchWorkspace] = useReducer(
    sessionWorkspaceReducer,
    initialSessionId,
    (sessionId): SessionWorkspaceState =>
      createSessionWorkspaceState({
        withDraft: !sessionId,
        draftId: "draft:initial",
      }),
  );
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const activeTab = getActiveSessionTab(workspace);
  const documentTitle = getDocumentTitleForTab(activeTab);
  useEffect(() => {
    document.title = documentTitle;
    return () => {
      document.title = APP_TITLE;
    };
  }, [documentTitle]);
  const selectedSession = activeTab?.kind === "session" ? activeTab.session : null;
  const newSessionCwd = activeTab?.kind === "draft" ? activeTab.cwd : null;
  const assistantActive = activeTab?.kind === "assistant";
  const activeTabId = workspace.activeTabId;
  const openSessionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const tabId of workspace.tabOrder) {
      const sessionId = workspace.tabs[tabId]?.sessionId;
      if (sessionId) ids.add(sessionId);
    }
    return ids;
  }, [workspace.tabOrder, workspace.tabs]);
  const [defaultCwd, setDefaultCwd] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/default-cwd", { method: "POST" })
      .then((response) => response.json())
      .then((data: { cwd?: string }) => {
        if (!cancelled && data.cwd) setDefaultCwd(data.cwd);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const [assistantCwd, setAssistantCwd] = useState<string | null>(null);
  useEffect(() => {
    if (!assistantActive || assistantCwd || !defaultCwd) return;
    setAssistantCwd(defaultCwd);
  }, [assistantActive, assistantCwd, defaultCwd]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pendingScrollEntryIds, setPendingScrollEntryIds] = useState<Record<string, string | null>>({});
  const [explorerRefreshKey, setExplorerRefreshKey] = useState(0);
  const [modelsRefreshKey, setModelsRefreshKey] = useState(0);
  const [settingsConfigOpen, setSettingsConfigOpen] = useState(false);
  const cwdSettingsTarget = useCwdSettingsPanelTarget();
  const cwdSettingsOpen = cwdSettingsTarget !== null;
  useEffect(() => {
    if (cwdSettingsOpen) setSettingsConfigOpen(false);
  }, [cwdSettingsOpen]);
  useEffect(() => {
    if (settingsConfigOpen) closeCwdSettingsPanel();
  }, [settingsConfigOpen]);
  const [cwdPickerOpen, setCwdPickerOpen] = useState(false);
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);
  const [sidebarIntent, setSidebarIntent] = useState<boolean | null>(null);
  const sidebarDefault = sidebarInitiallyOpen(layout.sidebarOpenByDefault, narrow);
  const sidebarDefaultRef = useRef(sidebarDefault);
  sidebarDefaultRef.current = sidebarDefault;
  const sidebarOpen = sidebarIntent ?? sidebarDefault;
  const setSidebarOpen = useCallback((next: boolean | ((open: boolean) => boolean)) => {
    setSidebarIntent((intent) => {
      const current = intent ?? sidebarDefaultRef.current;
      return typeof next === "function" ? next(current) : next;
    });
  }, []);
  const explorerReveal = useExplorerReveal();

  useEffect(() => {
    if (!explorerReveal) return;
    setSidebarOpen(true);
  }, [explorerReveal, setSidebarOpen]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const overlayOpen = useMemo<OverlayOpenState>(
    () => ({
      palette: paletteOpen,
      settings: settingsConfigOpen,
      cwdSettings: cwdSettingsOpen,
      cwdPicker: cwdPickerOpen,
      panelOverlay: rightPanelState !== "closed",
      sidebarDrawer: sidebarOpen,
      mainView: mainViewState.active !== "chat",
    }),
    [
      paletteOpen,
      settingsConfigOpen,
      cwdSettingsOpen,
      cwdPickerOpen,
      rightPanelState,
      sidebarOpen,
      mainViewState.active,
    ],
  );
  const mainViewPopRef = useRef<MainViewPopHandler | null>(null);
  const closeOverlayLayer = useCallback(
    (layer: OverlayLayerId) => {
      switch (layer) {
        case "palette":
          setPaletteOpen(false);
          return;
        case "settings":
          setSettingsConfigOpen(false);
          return;
        case "cwdSettings":
          closeCwdSettingsPanel();
          return;
        case "cwdPicker":
          setCwdPickerOpen(false);
          return;
        case "panelOverlay":
          setPanelMode("closed");
          return;
        case "sidebarDrawer":
          setSidebarOpen(false);
          return;
        case "mainView":
          if (mainViewPopRef.current?.() === true) return;
          void handleLeaveMainView();
          return;
      }
    },
    [handleLeaveMainView, setPanelMode, setSidebarOpen],
  );
  useOverlayHistory({
    scope: narrow ? "narrow" : "wide",
    open: overlayOpen,
    onCloseLayer: closeOverlayLayer,
  });
  const chatInputRefs = useRef<Map<string, RefObject<ChatInputHandle | null>>>(new Map());
  const rightPanelRef = useRef<HTMLDivElement | null>(null);
  const rightPanelSelection = useTextSelection(rightPanelRef, textSelectionEnabled);
  const confirm = useConfirm();
  const { setActiveSessionId: setActivePermissionSession, removeSessionRequests: removeSessionPermissionRequests } =
    usePendingPermissions();

  useEffect(() => subscribeModelsConfigSaved(() => setModelsRefreshKey((k) => k + 1)), []);

  useEffect(() => {
    setActivePermissionSession(selectedSession?.id ?? null);
  }, [selectedSession?.id, setActivePermissionSession]);

  const agentControls = useAgentControls();

  const openPalette = useCallback(() => {
    setSettingsConfigOpen(false);
    setPaletteOpen(true);
  }, []);
  const closeTopPanel = useCallback(() => {
    leaveMainView();
  }, [leaveMainView]);

  const { branchTree, branchActiveLeafId, isStreaming, agentRunning, currentModel, thinkingLevel } =
    useSessionUiState();
  const handleBranchLeafChange = useSessionLeafChange();

  const getActiveChatInput = useCallback(() => {
    if (!canFocusChatInput({ foreground: chatForeground })) return null;
    if (!activeTabId) return null;
    return chatInputRefs.current.get(activeTabId)?.current ?? null;
  }, [activeTabId, chatForeground]);

  const handleRightPanelQuote = useCallback(
    (text: string) => {
      getActiveChatInput()?.insertText(`> ${text}\n\n`);
    },
    [getActiveChatInput],
  );

  const handleAtMention = useCallback(
    (filePath: string) => {
      const cwd = selectedSession?.cwd ?? newSessionCwd;
      const displayPath = cwd ? getRelativeFilePath(filePath, cwd) : filePath;
      getActiveChatInput()?.insertText(displayPath);
    },
    [getActiveChatInput, selectedSession?.cwd, newSessionCwd],
  );

  const [initialSessionRestored, setInitialSessionRestored] = useState<boolean>(() => !initialSessionId);

  const handleCwdPicked = useCallback(
    async (cwd: string) => {
      if (!cwd || !activeTabId) return;
      if (activeTab?.kind === "draft") {
        if (cwd !== activeTab.cwd) {
          dispatchWorkspace({ type: "set_draft_cwd", tabId: activeTabId, cwd });
        }
        return;
      }
      if (!(await requestLeaveActiveMainView("leave_main_view"))) return;
      const draft = workspaceRef.current.tabOrder
        .map((id) => workspaceRef.current.tabs[id])
        .find((tab) => tab.kind === "draft");
      if (draft) {
        dispatchWorkspace({ type: "set_draft_cwd", tabId: draft.tabId, cwd });
        dispatchWorkspace({ type: "activate", tabId: draft.tabId });
      } else {
        dispatchWorkspace({ type: "ensure_draft", cwd });
      }
      closeTopPanel();
    },
    [activeTab, activeTabId, closeTopPanel, requestLeaveActiveMainView],
  );

  useEffect(() => {
    if (!initialSessionRestored) return;
    const draft = workspace.tabOrder.map((id) => workspace.tabs[id]).find((tab) => tab.kind === "draft");
    if (!draft || draft.cwd || !defaultCwd) return;
    dispatchWorkspace({ type: "set_draft_cwd", tabId: draft.tabId, cwd: defaultCwd });
  }, [initialSessionRestored, defaultCwd, workspace.tabOrder, workspace.tabs]);

  const handleSelectSession = useCallback(
    async (session: SessionInfo, isRestoreOrScroll?: boolean | string | null, scrollEntryId?: string | null) => {
      if (!(await requestLeaveActiveMainView("leave_main_view"))) return;
      const targetScrollEntryId = scrollEntryId ?? (typeof isRestoreOrScroll === "string" ? isRestoreOrScroll : null);
      dispatchWorkspace({ type: "open_session", session });
      setInitialSessionRestored(true);
      if (targetScrollEntryId) {
        const knownTab = getSessionTab(workspaceRef.current, session.id);
        const tabId = knownTab?.tabId ?? `session:${session.id}`;
        setPendingScrollEntryIds((prev) => ({ ...prev, [tabId]: targetScrollEntryId }));
      }
      closeTopPanel();
    },
    [closeTopPanel, requestLeaveActiveMainView],
  );

  const handleSelectSearchResult = useCallback(
    (result: SessionSearchResult) => {
      const sessionInfo: SessionInfo = {
        path: "",
        id: result.id,
        cwd: result.cwd,
        name: result.name,
        created: result.modified,
        modified: result.modified,
        messageCount: 0,
        firstMessage: "",
        running: false,
      };
      handleSelectSession(sessionInfo, false, result.firstMatchEntryId ?? null);
    },
    [handleSelectSession],
  );

  const handleNewSession = useCallback(
    async (_sessionId: string, cwd: string) => {
      if (!cwd) return;
      if (!(await requestLeaveActiveMainView("leave_main_view"))) return;
      const current = workspaceRef.current;
      const draft = current.tabOrder.map((id) => current.tabs[id]).find((tab) => tab.kind === "draft");
      if (draft) {
        if (draft.cwd !== cwd) dispatchWorkspace({ type: "set_draft_cwd", tabId: draft.tabId, cwd });
        dispatchWorkspace({ type: "activate", tabId: draft.tabId });
      } else {
        dispatchWorkspace({ type: "ensure_draft", cwd });
      }
      closeTopPanel();
    },
    [closeTopPanel, requestLeaveActiveMainView],
  );

  const handleLogout = useCallback(() => {
    void fetch("/api/auth/session/logout", { method: "POST" })
      .catch(() => undefined)
      .finally(() => {
        window.location.href = "/login";
      });
  }, []);

  const [usageSendSignals, setUsageSendSignals] = useState<Record<string, number>>({});
  const usageControllerRef = useRef<UsageCommandController | null>(null);
  if (!usageControllerRef.current) {
    usageControllerRef.current = createUsageCommandController({
      requestDefaultCwd: async () => {
        const response = await fetch("/api/default-cwd", { method: "POST" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { cwd?: string };
        if (!data.cwd) throw new Error("Missing cwd");
        return data.cwd;
      },
      querySlashResources: async (cwd) => {
        const response = await fetch(`/api/slash-commands?cwd=${encodeURIComponent(cwd)}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { commands?: SlashResource[] };
        return data.commands ?? [];
      },
      readSessionTabs: () => {
        const current = workspaceRef.current;
        return current.tabOrder
          .map((tabId) => current.tabs[tabId])
          .flatMap((tab) =>
            tab && tab.kind !== "assistant" ? [{ tabId: tab.tabId, kind: tab.kind, dirty: tab.dirty }] : [],
          );
      },
      ensureDraft: (cwd) => {
        const tabId = createDraftTabId();
        dispatchWorkspace({ type: "create_draft", tabId, cwd });
        return tabId;
      },
      activate: (tabId) => dispatchWorkspace({ type: "activate", tabId }),
      setDraftCwd: (tabId, cwd) => dispatchWorkspace({ type: "set_draft_cwd", tabId, cwd }),
      scheduleAutoSend: (tabId) => {
        setUsageSendSignals((previous) => ({ ...previous, [tabId]: (previous[tabId] ?? 0) + 1 }));
      },
      showErrorToast: (message) => toast.show({ kind: "error", message }),
    });
  }
  const usageController = usageControllerRef.current;
  const takePendingUsageSend = usageController.takePendingSend;
  const restorePendingUsageSend = usageController.restorePendingSend;
  const handleUsageRequest = useCallback(() => {
    void usageController.run();
  }, [usageController]);

  const handleSlashNew = useCallback(
    (cwdOverride?: string) => {
      const cwd = cwdOverride ?? selectedSession?.cwd ?? newSessionCwd;
      if (!cwd) return;
      handleNewSession("draft", cwd);
    },
    [selectedSession?.cwd, newSessionCwd, handleNewSession],
  );

  const handleSessionDraftCreate = useCallback(async () => {
    try {
      if (!(await requestLeaveActiveMainView("leave_main_view"))) return;
      const response = await fetch("/api/default-cwd", { method: "POST" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { cwd?: string };
      if (!data.cwd) throw new Error("Missing cwd");
      const current = workspaceRef.current;
      const existingDraft = current.tabOrder.map((id) => current.tabs[id]).find((tab) => tab?.kind === "draft");
      if (existingDraft) {
        if (existingDraft.cwd !== data.cwd) {
          dispatchWorkspace({ type: "set_draft_cwd", tabId: existingDraft.tabId, cwd: data.cwd });
        }
        dispatchWorkspace({ type: "activate", tabId: existingDraft.tabId });
      } else {
        dispatchWorkspace({ type: "ensure_draft", cwd: data.cwd });
      }
      closeTopPanel();
    } catch (error) {
      toast.show({
        kind: "error",
        message: t("Create failed"),
        description: error instanceof Error ? error.message : String(error),
      });
    }
  }, [closeTopPanel, requestLeaveActiveMainView, t, toast]);

  const handleOpenAssistant = useCallback(async () => {
    if (!(await requestLeaveActiveMainView("leave_main_view"))) return;
    dispatchWorkspace({ type: "open_assistant" });
    closeTopPanel();
  }, [closeTopPanel, requestLeaveActiveMainView]);

  const handleSessionCreated = useCallback((tabId: string, session: SessionInfo) => {
    dispatchWorkspace({ type: "upgrade_draft", tabId, session });
  }, []);

  const handleOpenScheduledSession = useCallback(
    async (sessionId: string) => {
      if (!(await requestLeaveActiveMainView("leave_main_view"))) return;
      dispatchWorkspace({ type: "open_session_by_id", sessionId });
      closeTopPanel();
    },
    [closeTopPanel, requestLeaveActiveMainView],
  );

  const handleAgentEnd = useCallback((tabId?: string) => {
    setRefreshKey((k) => k + 1);
    if (!tabId || tabId === workspaceRef.current.activeTabId) {
      setExplorerRefreshKey((k) => k + 1);
    }
  }, []);

  const handleFirstAssistantReady = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const handleSessionNameChange = useCallback((tabId: string, name: string) => {
    const tab = workspaceRef.current.tabs[tabId];
    if (tab?.sessionId) {
      dispatchWorkspace({ type: "update_session", sessionId: tab.sessionId, patch: { name } });
    }
  }, []);
  const handleSessionRenameCompleted = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);
  const handleSidebarSessionRenamed = useCallback((sessionId: string, name: string) => {
    dispatchWorkspace({ type: "update_session", sessionId, patch: { name } });
  }, []);

  const handleInitialRestoreDone = useCallback(() => {
    setInitialSessionRestored(true);
    if (workspaceRef.current.tabOrder.length === 0) {
      dispatchWorkspace({ type: "ensure_draft", cwd: defaultCwd });
    }
  }, [defaultCwd]);

  const handleSessionDeleted = useCallback(
    async (sessionId: string) => {
      setRefreshKey((k) => k + 1);
      dispatchWorkspace({ type: "close_session", sessionId });
      removeSessionPermissionRequests(sessionId);
      if (!(await requestLeaveActiveMainView("leave_main_view"))) return;
      closeTopPanel();
    },
    [closeTopPanel, removeSessionPermissionRequests, requestLeaveActiveMainView],
  );

  const handleDraftChange = useCallback((tabId: string, draft: { dirty: boolean }) => {
    dispatchWorkspace({ type: "set_dirty", tabId, dirty: draft.dirty });
  }, []);

  const handleAgentStatusChange = useCallback((tabId: string, status: { running: boolean; error: string | null }) => {
    const current = workspaceRef.current;
    const tab = current.tabs[tabId];
    if (!tab) return;
    const nextStatus: SessionTabStatus = status.error
      ? "error"
      : status.running
        ? "running"
        : current.activeTabId === tabId
          ? "idle"
          : tab.status === "running"
            ? "completed"
            : tab.status;
    dispatchWorkspace({ type: "set_status", tabId, status: nextStatus });
  }, []);

  const handleActivateSessionTab = useCallback((tabId: string) => {
    const tab = workspaceRef.current.tabs[tabId];
    if (!tab) return;
    dispatchWorkspace({ type: "activate", tabId });
    if (tab.status === "completed") {
      dispatchWorkspace({ type: "set_status", tabId, status: "idle" });
    }
  }, []);

  const handleCloseSessionTab = useCallback(
    async (tabId: string) => {
      const tab = workspaceRef.current.tabs[tabId];
      if (!tab) return;
      if (tab.dirty) {
        const ok = await confirm({
          title: t("Close draft?"),
          description: t("This tab has unsent text or images. They will be lost."),
          confirmLabel: t("Discard"),
          cancelLabel: t("Cancel"),
          destructive: true,
        });
        if (!ok) return;
      }
      dispatchWorkspace({ type: "close", tabId });
      setPendingScrollEntryIds((prev) => {
        if (!(tabId in prev)) return prev;
        const next = { ...prev };
        delete next[tabId];
        return next;
      });
      chatInputRefs.current.delete(tabId);
    },
    [confirm, t],
  );

  const handleBatchCloseSessionTabs = useCallback(
    async (tabId: string, mode: "left" | "right" | "others") => {
      const current = workspaceRef.current;
      const index = current.tabOrder.indexOf(tabId);
      if (index === -1) return;
      const ids =
        mode === "left"
          ? current.tabOrder.slice(0, index)
          : mode === "right"
            ? current.tabOrder.slice(index + 1)
            : current.tabOrder.filter((id) => id !== tabId);
      const dirtyCount = ids.filter((id) => current.tabs[id]?.dirty).length;
      if (dirtyCount > 0) {
        const ok = await confirm({
          title: t("Close drafts?"),
          description: t("Some tabs have unsent text or images. They will be lost."),
          confirmLabel: t("Discard"),
          cancelLabel: t("Cancel"),
          destructive: true,
        });
        if (!ok) return;
      }
      for (const id of ids) {
        dispatchWorkspace({ type: "close", tabId: id });
        setPendingScrollEntryIds((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        chatInputRefs.current.delete(id);
      }
    },
    [confirm, t],
  );
  const registerChatInputRef = useCallback((tabId: string, ref: RefObject<ChatInputHandle | null> | null) => {
    if (ref) chatInputRefs.current.set(tabId, ref);
    else chatInputRefs.current.delete(tabId);
  }, []);

  const [reloadCounters, setReloadCounters] = useState<Record<string, number>>({});
  const handleReloadSessionTab = useCallback(
    (tabId: string) => {
      const tab = workspaceRef.current.tabs[tabId];
      if (!tab || tab.kind !== "session") return;
      setReloadCounters((prev) => ({ ...prev, [tabId]: (prev[tabId] ?? 0) + 1 }));
      toast.show({ kind: "info", message: t("Refreshed") });
    },
    [t, toast],
  );

  useEffect(() => {
    if (!initialSessionRestored) return;
    const sessionId = activeTab?.sessionId ?? null;
    const current = searchParams.get("session");
    if (current === sessionId) return;
    const target = sessionId ? `?session=${encodeURIComponent(sessionId)}` : "/";
    router.replace(target, { scroll: false });
  }, [activeTab?.sessionId, initialSessionRestored, router, searchParams]);

  const handleOpenFile = useCallback((filePath: string, fileName: string, line?: number) => {
    dispatchPanelTabs({ type: "open_file", path: filePath, label: fileName, line });
  }, []);

  const handleTogglePanel = useCallback((kind: PanelViewKind) => {
    dispatchPanelTabs({ type: "toggle", kind });
  }, []);

  useEffect(() => {
    setPanelViewOpener((kind) => dispatchPanelTabs({ type: "open", kind }));
    return () => setPanelViewOpener(null);
  }, []);

  useEffect(() => {
    setBrowserPanelLoader((url) => {
      loadBrowserUrl(url);
      dispatchPanelTabs({ type: "open", kind: "browser" });
    });
    return () => setBrowserPanelLoader(null);
  }, []);

  const handleOpenSkillsPanel = useCallback(() => {
    void enterMainView("skills");
  }, [enterMainView]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const active = document.activeElement;
      const isEditable =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable);
      if (mod && e.key === "b" && !e.altKey) {
        if (!isEditable) {
          e.preventDefault();
          setSidebarOpen((v) => !v);
        }
        return;
      }
      if (mod && e.altKey && e.key === "b") {
        e.preventDefault();
        dispatchPanelTabs({
          type: "set_mode",
          mode: panelTabsRef.current.mode === "closed" ? "normal" : "closed",
        });
        return;
      }
      if (mod && e.key === "k") {
        e.preventDefault();
        if (paletteOpen) {
          setPaletteOpen(false);
        } else {
          openPalette();
        }
        return;
      }
      if (e.key === " " && !e.ctrlKey && !e.metaKey && !e.altKey && !paletteOpen && getActiveChatInput()) {
        if (!isEditable) {
          e.preventDefault();
          getActiveChatInput()?.focus();
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [paletteOpen, openPalette, getActiveChatInput, chatForeground, setSidebarOpen]);

  const handleConversationTreeCardClick = useCallback(
    (cardId: string) => {
      if (agentRunning) return;
      const targetLeafId = findDeepestLeafEntryId(cardId, branchTree) ?? cardId;
      if (branchActiveLeafId !== targetLeafId) {
        handleBranchLeafChange(targetLeafId);
      }
    },
    [agentRunning, branchActiveLeafId, branchTree, handleBranchLeafChange],
  );

  const handleExpandGitPanel = useCallback(() => {
    setPanelMode("expanded");
  }, [setPanelMode]);

  const askPanelClose = useCallback(
    async (guard: {
      titleKey: string;
      descriptionKey: string;
      confirmLabelKey: string;
      params?: Record<string, string | number>;
    }): Promise<boolean> =>
      confirm({
        title: t(guard.titleKey),
        description: t(guard.descriptionKey, guard.params),
        confirmLabel: t(guard.confirmLabelKey),
        cancelLabel: t("Cancel"),
        destructive: true,
      }),
    [confirm, t],
  );

  useEffect(() => {
    setMainViewLeaveConfirm((guard) => askPanelClose(guard));
    return () => setMainViewLeaveConfirm(null);
  }, [askPanelClose]);

  const handleCloseFileTab = useCallback((tabId: string) => {
    dispatchPanelTabs({ type: "close", id: tabId });
  }, []);

  const handleCloseLeftTabs = useCallback((tabId: string) => {
    dispatchPanelTabs({ type: "close_left", id: tabId });
  }, []);

  const handleCloseRightTabs = useCallback((tabId: string) => {
    dispatchPanelTabs({ type: "close_right", id: tabId });
  }, []);

  const handleCloseOtherTabs = useCallback((tabId: string) => {
    dispatchPanelTabs({ type: "close_others", id: tabId });
  }, []);

  const [fileRefreshCounters, setFileRefreshCounters] = useState<Record<string, number>>({});
  const handleRefreshFileTab = useCallback(
    (tabId: string) => {
      setFileRefreshCounters((prev) => ({ ...prev, [tabId]: (prev[tabId] ?? 0) + 1 }));
      toast.show({ kind: "info", message: t("Refreshed") });
    },
    [t, toast],
  );

  const handleTabContextMenu = useCallback(
    (tabId: string, x: number, y: number, triggerElement: HTMLElement | null) => {
      const idx = openTabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return;
      const tab = openTabs[idx];
      const hasLeft = idx > 0;
      const hasRight = idx < openTabs.length - 1;
      const hasOthers = openTabs.length > 1;
      const copyPath = async (text: string) => {
        try {
          await copyToClipboard(text);
        } catch {}
        toast.show({ kind: "success", message: t("Copied") });
      };
      const cwd = selectedSession?.cwd ?? newSessionCwd ?? undefined;
      const fileItems: ContextMenuItem[] =
        tab.kind === "file"
          ? [
              { key: "refresh", label: t("Refresh"), onSelect: () => handleRefreshFileTab(tabId) },
              {
                key: "download",
                label: t("Download"),
                onSelect: () => downloadFile(tab.params.path, tab.label ?? "download"),
              },
              {
                key: "copy-abs",
                label: t("Copy absolute path"),
                onSelect: () => {
                  void copyPath(tab.params.path);
                },
              },
              {
                key: "copy-rel",
                label: t("Copy relative path"),
                onSelect: () => {
                  void copyPath(getRelativeFilePath(tab.params.path, cwd));
                },
              },
            ]
          : [];
      const items: ContextMenuItem[] = [
        ...fileItems,
        { key: "close", label: t("Close tab"), onSelect: () => handleCloseFileTab(tabId) },
        {
          key: "close-left",
          label: t("Close tabs to the left"),
          onSelect: () => handleCloseLeftTabs(tabId),
          disabled: !hasLeft,
        },
        {
          key: "close-right",
          label: t("Close tabs to the right"),
          onSelect: () => handleCloseRightTabs(tabId),
          disabled: !hasRight,
        },
        {
          key: "close-others",
          label: t("Close other tabs"),
          onSelect: () => handleCloseOtherTabs(tabId),
          disabled: !hasOthers,
        },
      ];
      cm.open({ x, y, items, triggerElement });
    },
    [
      openTabs,
      selectedSession?.cwd,
      newSessionCwd,
      t,
      toast,
      cm,
      handleRefreshFileTab,
      handleCloseFileTab,
      handleCloseLeftTabs,
      handleCloseRightTabs,
      handleCloseOtherTabs,
    ],
  );

  const handleFileDeleted = useCallback((filePath: string) => {
    dispatchPanelTabs({ type: "close_files_under", path: filePath });
  }, []);

  const showChat = initialSessionRestored && workspace.tabOrder.length > 0;

  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalFullscreen, setTerminalFullscreen] = useState(false);

  const [terminalHeight, setTerminalHeight] = useState<number>(() => {
    if (typeof window === "undefined") return layout.sizes.defaultTerminalHeight;
    try {
      return resolveTerminalHeight(
        layout.sizes,
        localStorage.getItem(layout.terminalHeightStorageKey),
        window.innerHeight,
      );
    } catch {}
    return layout.sizes.defaultTerminalHeight;
  });

  useEffect(() => {
    try {
      localStorage.setItem(layout.terminalHeightStorageKey, String(terminalHeight));
    } catch {}
  }, [layout.terminalHeightStorageKey, terminalHeight]);

  const toggleTerminal = useCallback(() => {
    setTerminalOpen((v) => !v);
  }, []);

  useEffect(() => {
    if (!terminalOpen) setTerminalFullscreen(false);
  }, [terminalOpen]);

  const selectedSessionId = selectedSession?.id ?? null;
  const selectedCwd = selectedSession?.cwd ?? newSessionCwd ?? null;
  const [machine, setMachine] = useState<StatusBarSnapshot>({ os: "—", shell: "—", session: null });
  const { active: runningSessions } = useRunningSessions();
  const pushedCwdStatus = useCwdStatus(selectedCwd);
  const pushedGlobalStatus = useGlobalStatus();
  const shellStatusBar: ShellStatusBarData = {
    os: machine.os,
    shell: machine.shell,
    channels: pushedGlobalStatus?.channels.connected ?? 0,
    git: pushedCwdStatus?.git ?? EMPTY_GIT_SUMMARY,
    today: pushedGlobalStatus?.today ?? null,
    session: machine.session,
  };

  useEffect(() => {
    let active: AbortController | null = null;
    const refresh = () => {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      const query = selectedSessionId ? `?sessionId=${encodeURIComponent(selectedSessionId)}` : "";
      void (async () => {
        try {
          const response = await fetch(`/api/status-bar${query}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!response.ok) return;
          const data = (await response.json()) as StatusBarSnapshot;
          if (active === controller) setMachine(data);
        } catch {}
      })();
    };
    const onVisibility = () => {
      if (document.hidden) {
        active?.abort();
        active = null;
        return;
      }
      refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      active?.abort();
      active = null;
    };
  }, [selectedSessionId, pushedGlobalStatus]);

  const rightBarCtx: RightBarCtx = {
    rightPanelState,
    activeTabKind: activeRightPanelKind,
    selectedSessionId,
    selectedCwd,
    t,
    toggleRightPanel: () => setPanelMode(rightPanelState === "closed" ? "normal" : "closed"),
    togglePanel: handleTogglePanel,
  };
  const panelBodyCtx: PanelBodyCtx = {
    rightPanelState,
    selectedSessionId,
    cwd: selectedCwd,
    onSelectSession: handleSelectSession,
    currentModel,
    thinkingLevel,
    isStreaming,
    agentRunning,
    onConversationTreeCardClick: handleConversationTreeCardClick,
    gitDiffOpenCount,
    onExpandGitPanel: handleExpandGitPanel,
    openSessionById: handleOpenScheduledSession,
    onNewSession: handleSlashNew,
    onClosePanelTab: () => {
      if (activeFileTabId) handleCloseFileTab(activeFileTabId);
    },
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.key === "`") {
        e.preventDefault();
        setTerminalOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const startTerminalDrag = useCallback(
    (startY: number) => {
      const startH = terminalHeight;
      const onMove = (ev: MouseEvent) => {
        const next = startH - (ev.clientY - startY);
        setTerminalHeight(clampTerminalHeight(layout.sizes, next, window.innerHeight));
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        document.body.style.userSelect = "";
      };
      document.body.style.userSelect = "none";
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [layout.sizes, terminalHeight],
  );

  const terminalDefaultCwd = useMemo(() => {
    const sessionCwd = selectedSession?.cwd ?? newSessionCwd;
    if (sessionCwd) return sessionCwd;
    try {
      return localStorage.getItem("pi-terminal-cwd") || "~";
    } catch {
      return "~";
    }
  }, [selectedSession, newSessionCwd]);

  useEffect(() => {
    if (rightPanelState === "closed") return;
    if (activeRightPanelKind === null) return;
    const id = panelButtonIdForKind(activeRightPanelKind);
    if (id === null) return;
    if (isRightBarButtonVisible(rightSideBarConfig, id)) return;
    setPanelMode("closed");
  }, [rightPanelState, activeRightPanelKind, rightSideBarConfig, setPanelMode]);

  const commandContext = useMemo<CommandContext>(
    () => ({
      setTheme: theme.setPreset,
      setLocale,
      newSession: handleSlashNew,
      openSettings: () => setSettingsConfigOpen(true),
      openCwdPicker: () => setCwdPickerOpen(true),
      toggleSidebar: () => setSidebarOpen((v) => !v),
      toggleRightPanel: () =>
        dispatchPanelTabs({
          type: "set_mode",
          mode: panelTabsRef.current.mode === "closed" ? "normal" : "closed",
        }),
      togglePanel: handleTogglePanel,
      enterMainView,
      agentControls,
      hasSession: selectedSession !== null || newSessionCwd !== null,
    }),
    [
      theme.setPreset,
      setLocale,
      handleSlashNew,
      setCwdPickerOpen,
      handleTogglePanel,
      enterMainView,
      agentControls,
      selectedSession,
      newSessionCwd,
      setSidebarOpen,
    ],
  );

  const commands = useMemo<Command[]>(
    () => buildCommands(commandContext, t, PANEL_COMMAND_ICON_BY_KIND, MAIN_VIEW_COMMAND_ICON_BY_KIND, hiddenMainViews),
    [commandContext, t, hiddenMainViews],
  );

  const sidebarToggleLeading = (
    <Tooltip content={sidebarOpen ? t("Hide sidebar") : t("Show sidebar")}>
      <button
        type="button"
        onClick={() => setSidebarOpen((v) => !v)}
        aria-label={sidebarOpen ? t("Hide sidebar") : t("Show sidebar")}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 36,
          height: 36,
          padding: 0,
          background: "none",
          border: "none",
          color: "var(--text-muted)",
          cursor: "pointer",
          flexShrink: 0,
          transition: "color 0.12s",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = "var(--text)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = "var(--text-muted)";
        }}
      >
        <MorphToggleIcon from={MENU} to={PANEL_LEFT} active={sidebarOpen} />
      </button>
    </Tooltip>
  );

  const showExpandPanelLeading = !narrow && selectCanExpand(panelTabsState);

  const expandPanelLeading = showExpandPanelLeading ? (
    <Tooltip content={rightPanelState === "expanded" ? t("Collapse panel") : t("Expand panel")}>
      <button
        type="button"
        onClick={() => setPanelMode(rightPanelState === "expanded" ? "normal" : "expanded")}
        aria-label={rightPanelState === "expanded" ? t("Collapse panel") : t("Expand panel")}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 36,
          height: 36,
          padding: 0,
          background: "none",
          border: "none",
          color: rightPanelState === "expanded" ? "var(--accent)" : "var(--text-muted)",
          cursor: "pointer",
          flexShrink: 0,
          transition: "color 0.12s",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = "var(--accent)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = rightPanelState === "expanded" ? "var(--accent)" : "var(--text-muted)";
        }}
      >
        {rightPanelState === "expanded" ? <ExpandLeftIcon /> : <ExpandRightIcon size={16} />}
      </button>
    </Tooltip>
  ) : null;

  const chatHiddenByTerminalFullscreen = terminalFullscreen;
  const mainViewInForeground = !chatForeground;
  const chatHidden = chatHiddenByTerminalFullscreen || mainViewInForeground;
  const chatBody = (
    <>
      {showChat && !narrow && (
        <SessionTabBar
          leadingControl={sidebarToggleLeading}
          tabs={workspace.tabOrder
            .map((tabId) => workspace.tabs[tabId])
            .filter((tab): tab is SessionTab => Boolean(tab))}
          activeTabId={activeTabId}
          onSelectTab={handleActivateSessionTab}
          onCloseTab={(tabId) => {
            void handleCloseSessionTab(tabId);
          }}
          onBatchClose={(tabId, mode) => {
            void handleBatchCloseSessionTabs(tabId, mode);
          }}
          onReload={handleReloadSessionTab}
          onReorder={(tabId, toIndex) => dispatchWorkspace({ type: "reorder", tabId, toIndex })}
          onNewSession={() => handleSlashNew()}
        />
      )}

      <div style={{ flex: 1, overflow: "hidden", position: "relative" }}>
        {showChat &&
          workspace.tabOrder.map((tabId) => {
            const tab = workspace.tabs[tabId];
            if (!tab) return null;
            if (tab.kind === "assistant") {
              return (
                <AssistantConversation
                  key={tab.tabId}
                  tabId={tab.tabId}
                  isActive={tab.tabId === activeTabId}
                  onAgentStatusChange={(status) => handleAgentStatusChange(tab.tabId, status)}
                />
              );
            }
            return (
              <WorkspaceChatTab
                key={`${tab.tabId}:${reloadCounters[tab.tabId] ?? 0}`}
                tab={tab}
                isActive={tab.tabId === activeTabId}
                foreground={chatForeground}
                registerChatInputRef={registerChatInputRef}
                onAgentEnd={handleAgentEnd}
                onSessionCreated={handleSessionCreated}
                onSessionInfoLoaded={(_tabId, session) =>
                  dispatchWorkspace({ type: "open_session", session, activate: false })
                }
                onFirstAssistantReady={handleFirstAssistantReady}
                modelsRefreshKey={modelsRefreshKey}
                scrollToEntryId={pendingScrollEntryIds[tab.tabId] ?? null}
                onScrollComplete={() =>
                  setPendingScrollEntryIds((prev) => {
                    if (!(tab.tabId in prev)) return prev;
                    const next = { ...prev };
                    delete next[tab.tabId];
                    return next;
                  })
                }
                onNewSessionRequest={handleSlashNew}
                onUsageRequest={handleUsageRequest}
                usageSendSignal={usageSendSignals[tab.tabId] ?? 0}
                takePendingUsageSend={takePendingUsageSend}
                restorePendingUsageSend={restorePendingUsageSend}
                onOpenSession={handleOpenScheduledSession}
                onCwdChange={handleCwdPicked}
                onRenameCompleted={handleSessionRenameCompleted}
                onSessionNameChange={handleSessionNameChange}
                onOpenFile={handleOpenFile}
                onOpenSkillsPanel={handleOpenSkillsPanel}
                onDraftChange={handleDraftChange}
                onAgentStatusChange={handleAgentStatusChange}
                textSelectionEnabled={textSelectionEnabled}
              />
            );
          })}
      </div>
    </>
  );

  const mainViewBodyCtx: Omit<MainViewBodyCtx, "visible"> = {
    cwd: selectedCwd,
    selectedSessionId,
    openSessionById: handleOpenScheduledSession,
    onExit: handleLeaveMainView,
    openSettings: () => setSettingsConfigOpen(true),
  };
  const mainViewBadges = renderMainViewBadges();
  const mainViewHidden = activeMainViewKind === null || terminalFullscreen;
  const mainViewBody = (
    <div style={{ flex: 1, minHeight: 0, overflow: "hidden", position: "relative" }}>
      {activeMainViewKind !== null && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <MainViewPopProvider target={mainViewPopRef}>
            {MAIN_VIEW_BODY_BY_KIND[activeMainViewKind]({
              ...mainViewBodyCtx,
              visible: true,
            })}
          </MainViewPopProvider>
        </div>
      )}
    </div>
  );

  const panelCard = (
    <>
      <div
        data-hit-surface
        style={{
          display: "flex",
          alignItems: "center",
          flexShrink: 0,
          background: "transparent",
          height: narrow ? "var(--hit-min)" : 34,
          borderRadius: "var(--panel-radius) var(--panel-radius) 0 0",
          overflow: "hidden",
          padding: "0 6px",
          gap: 2,
        }}
      >
        {expandPanelLeading && (
          <div style={{ flexShrink: 0, display: "flex", alignItems: "stretch" }}>{expandPanelLeading}</div>
        )}
        <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
          <TabBar
            tabs={openTabs}
            activeTabId={activeFileTabId ?? ""}
            onSelectTab={(tabId) => {
              dispatchPanelTabs({ type: "activate", id: tabId });
            }}
            onCloseTab={(tabId) => {
              handleCloseFileTab(tabId);
            }}
            onContextMenu={handleTabContextMenu}
          />
        </div>
        {narrow && (
          <Tooltip content={t("Close panel")}>
            <button
              type="button"
              data-hit
              data-narrow-panel-close=""
              aria-label={t("Close panel")}
              onClick={() => setPanelMode("closed")}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 34,
                height: 34,
                padding: 0,
                border: "none",
                background: "none",
                color: "var(--text-muted)",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <ICONS.close size={16} />
            </button>
          </Tooltip>
        )}
      </div>

      <div ref={rightPanelRef} style={{ flex: 1, overflow: "hidden" }}>
        {activePanelTab === null ? (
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
        ) : activePanelTab.kind === "file" ? (
          <FileViewer
            key={`${activePanelTab.id}:${fileRefreshCounters[activePanelTab.id] ?? 0}`}
            filePath={activePanelTab.params.path}
            line={activePanelTab.params.line}
            revealKey={activePanelTab.openCount}
            cwd={selectedSession?.cwd ?? newSessionCwd ?? undefined}
            rightPanelState={rightPanelState}
          />
        ) : (
          PANEL_BODY_BY_KIND[activePanelTab.kind](panelBodyCtx)
        )}
      </div>
    </>
  );

  const sidebarContent = (
    <SessionSidebar
      selectedSession={selectedSession}
      selectedSessionId={selectedSession?.id ?? null}
      openSessionIds={openSessionIds}
      onSelectSession={handleSelectSession}
      initialSessionId={initialSessionId}
      onInitialRestoreDone={handleInitialRestoreDone}
      refreshKey={refreshKey}
      onSessionDeleted={handleSessionDeleted}
      onSessionRenamed={handleSidebarSessionRenamed}
      onNewSession={handleSlashNew}
      onCreateSessionDraft={handleSessionDraftCreate}
      onOpenAssistant={assistantSidebarEntryEnabled ? handleOpenAssistant : undefined}
      onOpenMainView={setMainView}
      activeMainView={activeMainViewKind}
      hiddenMainViews={hiddenMainViews}
      mainViewBadges={mainViewBadges}
      assistantActive={assistantActive}
      assistantCwd={assistantCwd}
      selectedCwd={selectedSession?.cwd ?? newSessionCwd ?? null}
      onOpenFile={handleOpenFile}
      explorerRefreshKey={explorerRefreshKey}
      activeFilePath={
        panelTabsState.mode !== "closed" && activePanelTab?.kind === "file" ? activePanelTab.params.path : null
      }
      onAtMention={handleAtMention}
      onOpenSearch={openPalette}
      onFileDeleted={handleFileDeleted}
      onOpenSettings={() => setSettingsConfigOpen(true)}
      onLogout={handleLogout}
      profileRefreshKey={profileRefreshKey}
    />
  );

  const narrowTitle =
    activeTab?.kind === "session" && activeTab.session
      ? getSessionTabTitle(activeTab.session)
      : activeTab?.kind === "assistant"
        ? t("Assistant")
        : t("New session");

  const shellState: ShellLayoutState = {
    sidebarOpen,
    chatCollapsed: chatHidden,
    mainViewCollapsed: mainViewHidden,
    terminalOpen,
    terminalFullscreen,
    terminalHeight,
    rightPanelMode: rightPanelState,
  };

  return (
    <>
      <ShellLayout
        layout={layout}
        mode={narrow ? "narrow" : "wide"}
        state={shellState}
        onCloseSidebar={() => setSidebarOpen(false)}
        onTerminalDragStart={startTerminalDrag}
        slots={{
          sidebar: sidebarContent,
          chat: chatBody,
          mainView: mainViewBody,
          terminal: (
            <TerminalPanel
              defaultCwd={terminalDefaultCwd}
              open={terminalOpen}
              fullscreen={terminalFullscreen}
              onToggleFullscreen={() => setTerminalFullscreen((value) => !value)}
              onClosePanel={() => {
                setTerminalFullscreen(false);
                setTerminalOpen(false);
              }}
            />
          ),
          rightPanel: panelCard,
          statusBar: (
            <ShellStatusBar
              sizes={layout.sizes}
              statusBar={shellStatusBar}
              runningSessions={runningSessions}
              terminalOpen={terminalOpen}
              onToggleTerminal={toggleTerminal}
              onOpenGitDiff={() => handleTogglePanel("gitDiff")}
              onOpenActiveSession={handleOpenScheduledSession}
            />
          ),
          rightBar: <RightBarColumn cfg={rightSideBarConfig} ctx={rightBarCtx} />,
          narrowTopBar: (
            <NarrowTopBar
              title={narrowTitle}
              sidebarOpen={sidebarOpen}
              onToggleSidebar={() => setSidebarOpen((open) => !open)}
              statusBar={shellStatusBar}
              runningSessions={runningSessions}
              onOpenGitDiff={() => handleTogglePanel("gitDiff")}
              onOpenActiveSession={handleOpenScheduledSession}
              onOpenSettings={() => setSettingsConfigOpen(true)}
              onOpenPalette={openPalette}
            />
          ),
          narrowBottomBar: (
            <NarrowBottomBar
              panelOpenCount={openTabs.length}
              panelMode={rightPanelState}
              onTogglePanel={() => setPanelMode(rightPanelState === "closed" ? "normal" : "closed")}
              terminalOpen={terminalOpen}
              onToggleTerminal={toggleTerminal}
            />
          ),
        }}
      />
      <WallpaperLayer />
      {settingsConfigOpen && (
        <SettingsModal
          onClose={() => setSettingsConfigOpen(false)}
          onProfileSaved={() => setProfileRefreshKey((k) => k + 1)}
          narrow={narrow}
        />
      )}
      {cwdSettingsTarget && (
        <CwdSettingsPanel
          key={`${cwdSettingsTarget.cwd}:${cwdSettingsTarget.section}`}
          target={cwdSettingsTarget}
          onClose={closeCwdSettingsPanel}
          onSelectSession={handleSelectSession}
          narrow={narrow}
        />
      )}
      <CwdPicker
        cwd={selectedSession?.cwd ?? newSessionCwd ?? null}
        onCwdChange={handleCwdPicked}
        open={cwdPickerOpen}
        onOpenChange={setCwdPickerOpen}
        hideTrigger
      />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        cwd={selectedSession?.cwd ?? newSessionCwd ?? null}
        onSelectSession={handleSelectSearchResult}
        commands={commands}
        t={t}
      />
      <TextSelectionToolbar
        state={rightPanelSelection}
        onQuote={handleRightPanelQuote}
        onHide={rightPanelSelection.hide}
      />
      <TranslateBubble />
    </>
  );
}
