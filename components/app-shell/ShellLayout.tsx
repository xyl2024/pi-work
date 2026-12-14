"use client";

import { Fragment, type ReactNode } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
import { useI18n } from "@/hooks/useI18n";
import { useShellNarrowLayout } from "@/hooks/useShellNarrowLayout";
import {
  hasRegion,
  omitRegions,
  regionSpec,
  regionsInGroup,
  rightPanelWidth,
  sidebarWidth,
  terminalRegionBox,
  type ShellLayout as ShellLayoutConfig,
  type ShellLayoutMode,
  type ShellLayoutState,
  type ShellRegionId,
} from "@/lib/shared/shell-layout";
import { ShellModeContext } from "./shellModeContext";

export { ShellModeContext };

export interface ShellSlots {
  sidebar: ReactNode;
  chat: ReactNode;
  mainView: ReactNode;
  terminal: ReactNode;
  rightPanel: ReactNode;
  statusBar: ReactNode;
  rightBar: ReactNode;
  narrowTopBar?: ReactNode;
  narrowBottomBar?: ReactNode;
}

export interface ShellLayoutProps {
  layout: ShellLayoutConfig;
  mode?: ShellLayoutMode;
  overlay?: boolean;
  state: ShellLayoutState;
  slots: ShellSlots;
  onCloseSidebar: () => void;
  onTerminalDragStart: (clientY: number) => void;
}

export function ShellLayout({
  layout,
  mode,
  overlay,
  state,
  slots,
  onCloseSidebar,
  onTerminalDragStart,
}: ShellLayoutProps) {
  const { t } = useI18n();
  const detected = useShellNarrowLayout();
  const narrow = mode ? mode === "narrow" : detected;
  const overlaid = overlay ?? narrow;
  const sizes = layout.sizes;
  const effectiveLayout = narrow ? omitRegions(layout, ["rightBar", "statusBar"]) : layout;
  const terminalResizable = state.terminalOpen && !state.terminalFullscreen && !narrow;
  const drawerOpen = narrow && state.sidebarOpen;
  const overlayOpen = overlaid && state.sidebarOpen;
  const rightPanelOverlaid = overlaid && state.rightPanelMode !== "closed";

  const card = (id: ShellRegionId, collapsed: boolean, content: ReactNode) => (
    <div
      data-shell-region={id}
      style={{
        flex: collapsed ? "0 0 0%" : "1 1 0%",
        minHeight: collapsed || narrow ? 0 : sizes.minChatHeight,
        display: collapsed ? "none" : "flex",
        flexDirection: "column",
        overflow: "hidden",
        borderRadius: "var(--panel-radius)",
        border: "1px solid var(--panel-border)",
        background: "var(--surface-workspace)",
      }}
    >
      {content}
    </div>
  );

  const terminalBox = terminalRegionBox(state, narrow);

  const terminalRegion = (
    <Fragment key="terminal">
      {!narrow && (
        <Tooltip content={t("Drag to resize")}>
          <div
            data-shell-terminal-handle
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
      )}
      <div
        data-shell-region="terminal"
        style={{
          flexShrink: terminalBox.flexShrink,
          flexGrow: terminalBox.flexGrow,
          flexBasis: terminalBox.flexBasis,
          minHeight: 0,
          overflow: "hidden",
          border: state.terminalOpen ? "1px solid var(--panel-border)" : "none",
          borderRadius: state.terminalOpen ? "var(--panel-radius)" : 0,
          background: "var(--surface-workspace)",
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
      {regionsInGroup(effectiveLayout, "column").map((region) => (
        <Fragment key={region.id}>{columnRegion(region.id)}</Fragment>
      ))}
    </div>
  );

  const sidebar = regionSpec(effectiveLayout, "sidebar");

  const backdrop =
    sidebar && sidebar.collapse === "overlay" ? (
      <div
        className="sidebar-overlay-backdrop"
        aria-hidden={!overlayOpen}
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
      data-shell-drawer={narrow ? (drawerOpen ? "open" : "closed") : undefined}
      inert={narrow ? !drawerOpen : undefined}
      className={`sidebar-container${state.sidebarOpen ? "" : " sidebar-closed"}`}
      style={
        narrow
          ? {
              position: "fixed",
              top: 0,
              bottom: 0,
              left: 0,
              zIndex: 200,
              display: "flex",
              flexDirection: "column",
              width: "var(--narrow-drawer-width)",
              background: "var(--surface-rail)",
              border: "1px solid var(--panel-border)",
              transform: drawerOpen ? "translateX(0)" : "translateX(-100%)",
              boxShadow: drawerOpen ? "var(--elevation-prominent)" : "none",
              transition: "transform 0.25s ease, box-shadow 0.25s ease",
            }
          : {
              background: "var(--surface-rail)",
              border: "1px solid var(--panel-border)",
              display: "flex",
              flexDirection: "column",
              flexShrink: 0,
              zIndex: 200,
              width: sidebarWidth(layout, state),
              minWidth: sidebarWidth(layout, state),
            }
      }
    >
      {slots.sidebar}
    </div>
  ) : null;

  const rightPanelRegion = hasRegion(effectiveLayout, "rightPanel") ? (
    <div
      data-shell-region="rightPanel"
      data-shell-overlay={rightPanelOverlaid ? "true" : undefined}
      className={`right-panel-container right-panel-${state.rightPanelMode}`}
      style={
        narrow
          ? {
              display: rightPanelOverlaid ? "flex" : "none",
              flexDirection: "column",
              position: "fixed",
              inset: 0,
              zIndex: 210,
              width: "100%",
              minWidth: 0,
              background: "var(--surface-workspace)",
            }
          : rightPanelOverlaid
            ? {
                display: "flex",
                flexDirection: "column",
                border: "1px solid var(--panel-border)",
                background: "var(--surface-workspace)",
                position: "fixed",
                top: 0,
                right: 0,
                bottom: 0,
                zIndex: 210,
                width: "88%",
                minWidth: 0,
              }
            : {
                display: "flex",
                flexDirection: "column",
                border: "1px solid var(--panel-border)",
                background: "var(--surface-workspace)",
                width: rightPanelWidth(layout, state),
                minWidth: rightPanelWidth(layout, state),
              }
      }
    >
      {slots.rightPanel}
    </div>
  ) : null;

  const messageFlow = (
    <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
      {backdrop}
      {sidebarRegion}
      {column}
      {rightPanelRegion}
    </div>
  );

  if (narrow) {
    return (
      <ShellModeContext.Provider value="narrow">
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            height: "100dvh",
            overflow: "hidden",
            background: "var(--bg-app)",
          }}
        >
          <div data-shell-bar="top" style={{ flexShrink: 0 }}>
            {slots.narrowTopBar}
          </div>
          <div
            style={{
              display: "flex",
              flex: 1,
              minHeight: 0,
              padding: "0 calc(var(--panel-padding) + var(--safe-inline))",
            }}
          >
            {messageFlow}
          </div>
          <div data-shell-bar="bottom" style={{ flexShrink: 0 }}>
            {slots.narrowBottomBar}
          </div>
        </div>
      </ShellModeContext.Provider>
    );
  }

  return (
    <ShellModeContext.Provider value="wide">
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
            {messageFlow}
            {hasRegion(effectiveLayout, "statusBar") ? slots.statusBar : null}
          </div>
          {hasRegion(effectiveLayout, "rightBar") ? slots.rightBar : null}
        </div>
      </div>
    </ShellModeContext.Provider>
  );
}
