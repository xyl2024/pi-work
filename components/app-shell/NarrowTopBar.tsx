"use client";

import { useCallback, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PopoverPortal, useDismissableLayer } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/Tooltip";
import { ICONS } from "@/components/ui/icons";
import { MorphToggleIcon } from "@/components/ui/MorphToggleIcon";
import { useFormatCurrency } from "@/hooks/useFormatCurrency";
import { useI18n } from "@/hooks/useI18n";
import { MENU, PANEL_LEFT } from "@/lib/client/icon-paths";
import type { ActiveSessionRow } from "@/lib/shared/running-sessions";
import { EMPTY_READING, hasSessionUsage, sessionUsageEntries, todayUsageReading } from "@/lib/shared/status-bar-format";
import type { ShellStatusBarData } from "./ShellStatusBar";

export interface NarrowTopBarProps {
  title: string;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  statusBar: ShellStatusBarData;
  runningSessions: readonly ActiveSessionRow[];
  onOpenGitDiff: () => void;
  onOpenActiveSession: (sessionId: string) => void;
  onOpenSettings: () => void;
  onOpenPalette: () => void;
}

const BAR_HEIGHT = 44;

const ROW_CLASS = "w-full rounded-[var(--radius-xs)] hover:bg-[var(--bg-hover)]";

const rowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  minHeight: 34,
  padding: "0 8px",
  border: "none",
  background: "transparent",
  color: "inherit",
  font: "inherit",
  textAlign: "left",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

function OverflowIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}

export function NarrowTopBar({
  title,
  sidebarOpen,
  onToggleSidebar,
  statusBar,
  runningSessions,
  onOpenGitDiff,
  onOpenActiveSession,
  onOpenSettings,
  onOpenPalette,
}: NarrowTopBarProps) {
  const { t } = useI18n();
  const { formatCost } = useFormatCurrency();
  const [menuOpen, setMenuOpen] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);
  const overflowRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const toggleMenu = useCallback(() => setMenuOpen((open) => !open), []);

  useDismissableLayer({
    enabled: menuOpen,
    containerRef: barRef,
    contentRef: popoverRef,
    triggerRef: overflowRef,
    onDismiss: closeMenu,
  });

  const act = (action?: () => void) => () => {
    setMenuOpen(false);
    action?.();
  };

  const reading = (key: string, content: ReactNode, action?: () => void): ReactNode =>
    action ? (
      <button
        key={key}
        type="button"
        data-hit
        data-narrow-overflow-entry={key}
        onClick={act(action)}
        className={ROW_CLASS}
        style={{ ...rowStyle, cursor: "pointer" }}
      >
        {content}
      </button>
    ) : (
      <div key={key} data-narrow-overflow-entry={key} style={rowStyle}>
        {content}
      </div>
    );

  const usage = statusBar.session;
  const usageEntries = usage && hasSessionUsage(usage) ? sessionUsageEntries(usage, formatCost) : [];
  const todayUsage = statusBar.today ? todayUsageReading(statusBar.today, formatCost) : null;

  const iconButton = (options: {
    entry: "drawer" | "overflow";
    label: string;
    active: boolean;
    onClick: () => void;
    children: ReactNode;
    ref?: React.RefObject<HTMLButtonElement | null>;
  }) => (
    <Tooltip content={options.label}>
      <button
        ref={options.ref}
        type="button"
        data-hit
        data-narrow-top-bar={options.entry}
        aria-label={options.label}
        aria-expanded={options.entry === "overflow" ? menuOpen : undefined}
        onClick={options.onClick}
        className="rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: BAR_HEIGHT,
          height: BAR_HEIGHT,
          padding: 0,
          border: "none",
          background: options.active ? "var(--bg-hover)" : "transparent",
          color: options.active ? "var(--accent)" : undefined,
          cursor: "pointer",
          flexShrink: 0,
        }}
      >
        {options.children}
      </button>
    </Tooltip>
  );

  return (
    <div
      ref={barRef}
      data-hit-surface
      style={{
        display: "flex",
        alignItems: "center",
        gap: 2,
        minHeight: BAR_HEIGHT,
        boxSizing: "border-box",
        paddingTop: "var(--safe-top)",
        paddingLeft: "var(--safe-inline)",
        paddingRight: "var(--safe-inline)",
        flexShrink: 0,
        background: "var(--bg-app)",
      }}
    >
      {iconButton({
        entry: "drawer",
        label: sidebarOpen ? t("Hide sidebar") : t("Show sidebar"),
        active: sidebarOpen,
        onClick: onToggleSidebar,
        children: <MorphToggleIcon from={MENU} to={PANEL_LEFT} active={sidebarOpen} />,
      })}
      <button
        type="button"
        data-hit
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={toggleMenu}
        className="rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)]"
        style={{
          flex: 1,
          minWidth: 0,
          height: BAR_HEIGHT,
          padding: "0 6px",
          border: "none",
          background: "transparent",
          color: "var(--text)",
          font: "inherit",
          fontSize: "var(--fs-13)",
          fontWeight: 500,
          textAlign: "center",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          cursor: "pointer",
        }}
      >
        {title}
      </button>
      {iconButton({
        entry: "overflow",
        label: t("Session menu"),
        active: menuOpen,
        onClick: toggleMenu,
        ref: overflowRef,
        children: <OverflowIcon />,
      })}
      <PopoverPortal
        open={menuOpen}
        triggerRef={overflowRef}
        popoverRef={popoverRef}
        placement="below"
        align="end"
        gap={4}
        contentDeps={[statusBar, runningSessions, usageEntries.length]}
        ariaLabel={t("Session menu")}
        style={{
          minWidth: 240,
          maxWidth: 340,
          maxHeight: 420,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          padding: 4,
          background: "var(--bg-elevated)",
          color: "var(--text)",
          borderRadius: "var(--radius-md)",
          boxShadow: "var(--elevation-prominent)",
          fontSize: "var(--fs-12)",
        }}
      >
        {reading(
          "machine",
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ICONS.terminalBox size={12} />
            {statusBar.os} : {statusBar.shell}
          </span>,
        )}
        {statusBar.git.branch != null &&
          reading(
            "gitDiff",
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <ICONS.gitBranch size={12} />
              {statusBar.git.branch}
              {statusBar.git.additions > 0 && (
                <span style={{ color: "var(--git-status-added)" }}>+{statusBar.git.additions}</span>
              )}
              {statusBar.git.deletions > 0 && (
                <span style={{ color: "var(--git-status-deleted)" }}>-{statusBar.git.deletions}</span>
              )}
            </span>,
            onOpenGitDiff,
          )}
        {reading(
          "activeSessions",
          <span>
            {t("Active sessions")}:{" "}
            <span style={{ color: runningSessions.length > 0 ? "var(--accent)" : "inherit" }}>
              {runningSessions.length}
            </span>
          </span>,
        )}
        {runningSessions.length === 0
          ? reading("noActiveSessions", <span style={{ color: "var(--text-dim)" }}>{t("No running sessions")}</span>)
          : runningSessions.map((session) => (
              <button
                key={session.id}
                type="button"
                data-hit
                data-active-session={session.id}
                onClick={act(() => onOpenActiveSession(session.id))}
                className={ROW_CLASS}
                style={{ ...rowStyle, paddingLeft: 22, cursor: "pointer" }}
              >
                {session.title}
              </button>
            ))}
        {reading(
          "channels",
          <span>
            {t("WeChat connections")}: {statusBar.channels}
          </span>,
        )}
        {usageEntries.map((entry) =>
          reading(
            entry.key,
            <span>
              {t(entry.labelKey)} {entry.value}
            </span>,
          ),
        )}
        {reading("today", <span>{todayUsage ? t("Today: {tokens} tokens · {cost}", todayUsage) : EMPTY_READING}</span>)}
        <div style={{ height: 1, margin: "4px 6px", background: "var(--border-soft)" }} />
        {reading(
          "settings",
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ICONS.gear size={12} />
            {t("Settings")}
          </span>,
          onOpenSettings,
        )}
        {reading(
          "palette",
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ICONS.palette size={12} />
            {t("Command palette")}
          </span>,
          onOpenPalette,
        )}
      </PopoverPortal>
    </div>
  );
}
