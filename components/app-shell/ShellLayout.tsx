"use client";

import { Fragment, type ReactNode } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
import { useI18n } from "@/hooks/useI18n";
import { useShellCompactLayout } from "@/hooks/useShellCompactLayout";
import {
  hasRegion,
  regionSpec,
  regionsInGroup,
  rightPanelWidth,
  sidebarWidth,
  type ShellLayout as ShellLayoutConfig,
  type ShellLayoutState,
  type ShellRegionId,
} from "@/lib/shared/shell-layout";

export interface ShellSlots {
  sidebar: ReactNode;
  chat: ReactNode;
  mainView: ReactNode;
  terminal: ReactNode;
  rightPanel: ReactNode;
  statusBar: ReactNode;
  rightBar: ReactNode;
}

export interface ShellLayoutProps {
  layout: ShellLayoutConfig;
  state: ShellLayoutState;
  slots: ShellSlots;
  onCloseSidebar: () => void;
  onTerminalDragStart: (clientY: number) => void;
}

export function ShellLayout({
  layout,
  state,
  slots,
  onCloseSidebar,
  onTerminalDragStart,
}: ShellLayoutProps) {
  const { t } = useI18n();
  const compact = useShellCompactLayout(layout.compactMediaQuery);
  const sizes = layout.sizes;
  const terminalResizable = state.terminalOpen && !state.terminalFullscreen;
  const overlayOpen = compact && state.sidebarOpen;
  const rightPanel = regionSpec(layout, "rightPanel");
  const rightPanelOverlaid =
    rightPanel?.collapse === "overlay" && compact && state.rightPanelMode !== "closed";

  const card = (id: ShellRegionId, collapsed: boolean, content: ReactNode) => (
    <div
      data-shell-region={id}
      style={{
        flex: collapsed ? "0 0 0%" : "1 1 0%",
        minHeight: collapsed ? 0 : sizes.minChatHeight,
        display: collapsed ? "none" : "flex",
        flexDirection: "column",
        overflow: "hidden",
        borderRadius: "var(--panel-radius)",
        border: "1px solid var(--panel-border)",
        background: "var(--bg)",
      }}
    >
      {content}
    </div>
  );

  const terminalRegion = (
    <Fragment key="terminal">
      <Tooltip content={t("Drag to resize")}>
        <div
          onMouseDown={(event) => {
            event.preventDefault();
            onTerminalDragStart(event.clientY);
          }}
          aria-hidden
          style={{
            flexShrink: 0,
            height: terminalResizable ? 5 : 0,
            cursor: terminalResizable ? "ns-resize" : "default",
            pointerEvents: terminalResizable ? "auto" : "none",
            background: "transparent",
            transition: "height 0.2s ease",
          }}
        />
      </Tooltip>
      <div
        data-shell-region="terminal"
        style={{
          flexShrink: state.terminalFullscreen ? 1 : 0,
          flexGrow: state.terminalFullscreen ? 1 : 0,
          flexBasis: state.terminalFullscreen ? 0 : state.terminalOpen ? state.terminalHeight : 0,
          minHeight: 0,
          overflow: "hidden",
          border: state.terminalOpen ? "1px solid var(--panel-border)" : "none",
          borderRadius: state.terminalOpen ? "var(--panel-radius)" : 0,
          background: "var(--bg)",
          display: "flex",
          flexDirection: "column",
          transition: "flex-basis 0.2s ease, flex-grow 0.2s ease",
        }}
      >
        {slots.terminal}
      </div>
    </Fragment>
  );

  const columnRegion = (id: ShellRegionId): ReactNode => {
    if (id === "chat") return card("chat", state.chatCollapsed, slots.chat);
    if (id === "mainView") return card("mainView", state.mainViewCollapsed, slots.mainView);
    if (id === "terminal") return terminalRegion;
    return null;
  };

  const column = (
    <div
      style={{
        flex: state.rightPanelMode === "expanded" ? "0 1 0%" : "1 1 0%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        minWidth: 0,
        gap: terminalResizable ? "var(--panel-gap-stack)" : 0,
        transition: "flex-grow 0.18s cubic-bezier(0.32, 0.72, 0, 1), gap 0.18s ease",
      }}
    >
      {regionsInGroup(layout, "column").map((region) => (
        <Fragment key={region.id}>{columnRegion(region.id)}</Fragment>
      ))}
    </div>
  );

  const sidebar = regionSpec(layout, "sidebar");

  const backdrop =
    sidebar?.collapse === "overlay" ? (
      <div
        className="sidebar-overlay-backdrop"
        onClick={onCloseSidebar}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 199,
          background: "rgba(0,0,0,0.4)",
          opacity: overlayOpen ? 1 : 0,
          pointerEvents: overlayOpen ? "auto" : "none",
          transition: "opacity 0.25s ease",
        }}
      />
    ) : null;

  const sidebarRegion = sidebar ? (
    <div
      data-shell-region="sidebar"
      className={`sidebar-container${state.sidebarOpen ? "" : " sidebar-closed"}`}
      style={{
        background: "var(--bg-panel)",
        border: "1px solid var(--panel-border)",
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
        zIndex: 200,
        width: sidebarWidth(layout, state),
        minWidth: sidebarWidth(layout, state),
      }}
    >
      {slots.sidebar}
    </div>
  ) : null;

  const rightPanelRegion = hasRegion(layout, "rightPanel") ? (
    <div
      data-shell-region="rightPanel"
      className={`right-panel-container right-panel-${state.rightPanelMode}`}
      style={{
        display: "flex",
        flexDirection: "column",
        border: "1px solid var(--panel-border)",
        background: "var(--bg)",
        position: rightPanelOverlaid ? "fixed" : undefined,
        top: rightPanelOverlaid ? 0 : undefined,
        right: rightPanelOverlaid ? 0 : undefined,
        bottom: rightPanelOverlaid ? 0 : undefined,
        zIndex: rightPanelOverlaid ? 210 : undefined,
        width: rightPanelOverlaid ? "88%" : rightPanelWidth(layout, state),
        minWidth: rightPanelOverlaid ? 0 : rightPanelWidth(layout, state),
      }}
    >
      {slots.rightPanel}
    </div>
  ) : null;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "calc(100dvh - env(titlebar-area-height, 0px))",
        overflow: "hidden",
        padding: "var(--panel-padding)",
        paddingBottom: 0,
        background: "var(--bg-app)",
      }}
    >
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <div style={{ display: "flex", flex: 1, flexDirection: "column", minWidth: 0, minHeight: 0 }}>
          <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
            {backdrop}
            {sidebarRegion}
            {column}
            {rightPanelRegion}
          </div>
          {hasRegion(layout, "statusBar") ? slots.statusBar : null}
        </div>
        {hasRegion(layout, "rightBar") ? slots.rightBar : null}
      </div>
    </div>
  );
}
