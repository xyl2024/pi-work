"use client";

import type { ReactNode } from "react";
import { Tooltip } from "../ui/Tooltip";
import { ICONS } from "../ui/icons";
import { ActiveSessionsButton } from "./ActiveSessionsButton";
import { useFormatCurrency } from "@/hooks/useFormatCurrency";
import { useI18n } from "@/hooks/useI18n";
import { useStatusStreamConnection } from "@/lib/client/status-stream-hooks";
import { EMPTY_READING, hasSessionUsage, sessionUsageEntries, todayUsageReading } from "@/lib/shared/status-bar-format";
import type { ActiveSessionRow } from "@/lib/shared/running-sessions";
import type { GlobalTodayUsage } from "@/lib/shared/status-stream-types";
import type { ShellLayoutSizes } from "@/lib/shared/shell-layout";
import type { SessionUsageSummary } from "@/lib/shared/token-audit-types";
import type { GitWorkingSummary } from "@/lib/shared/git-summary";

export interface ShellStatusBarData {
  os: string;
  shell: string;
  channels: number;
  git: GitWorkingSummary;
  today: GlobalTodayUsage | null;
  session: SessionUsageSummary | null;
}

export type ShellStatusBarItem = "machine" | "git" | "activeSessions" | "channels" | "usage" | "today";

export const SHELL_STATUS_BAR_ITEMS: readonly ShellStatusBarItem[] = [
  "machine",
  "git",
  "activeSessions",
  "channels",
  "usage",
  "today",
];

export interface ShellStatusBarProps {
  sizes: ShellLayoutSizes;
  statusBar: ShellStatusBarData;
  items?: readonly ShellStatusBarItem[];
  runningSessions?: readonly ActiveSessionRow[];
  terminalOpen: boolean;
  onToggleTerminal?: () => void;
  onOpenGitDiff: () => void;
  onOpenActiveSession?: (sessionId: string) => void;
}

export function ShellStatusBar({
  sizes,
  statusBar,
  items = SHELL_STATUS_BAR_ITEMS,
  runningSessions = [],
  terminalOpen,
  onToggleTerminal,
  onOpenGitDiff,
  onOpenActiveSession,
}: ShellStatusBarProps) {
  const { t } = useI18n();
  const { formatCost } = useFormatCurrency();
  const today = statusBar.today ? todayUsageReading(statusBar.today, formatCost) : null;
  const shown = (item: ShellStatusBarItem): boolean => items.includes(item);
  const stale = useStatusStreamConnection() === "unavailable";
  const cellState = stale ? "stale" : undefined;

  const usageItems = (usage: SessionUsageSummary): ReactNode => {
    if (!hasSessionUsage(usage)) return null;
    return sessionUsageEntries(usage, formatCost).map((entry) => (
      <Tooltip key={entry.key} content={t(entry.titleKey)}>
        <span style={{ marginLeft: 8, whiteSpace: "nowrap" }}>
          {t(entry.labelKey)} {entry.value}
        </span>
      </Tooltip>
    ));
  };

  return (
    <div
      data-shell-region="statusBar"
      style={{
        flexShrink: 0,
        minHeight: sizes.statusBarMinHeight,
        display: "flex",
        alignItems: "center",
        padding: "0 2px",
        border: "none",
        background: "transparent",
        color: "var(--text-faint)",
        fontSize: 11,
        lineHeight: 1,
        height: sizes.statusBarHeight,
        marginTop: 2,
        overflow: "hidden",
      }}
    >
      {shown("machine") &&
        (onToggleTerminal ? (
          <button
            type="button"
            onClick={onToggleTerminal}
            aria-label={t("Toggle terminal")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 2,
              border: "none",
              borderRadius: "var(--radius-xs)",
              background: "transparent",
              color: terminalOpen ? "var(--accent)" : "var(--text-faint)",
              padding: "2px 0",
              margin: 0,
              font: "inherit",
              lineHeight: 1,
              whiteSpace: "nowrap",
              cursor: "pointer",
              transition: "background-color 0.12s ease",
            }}
            onMouseEnter={(event) => {
              event.currentTarget.style.background = "color-mix(in srgb, var(--accent) 12%, transparent)";
            }}
            onMouseLeave={(event) => {
              event.currentTarget.style.background = "transparent";
            }}
          >
            <ICONS.terminalBox size={12} />
            {statusBar.os} : {statusBar.shell}
          </button>
        ) : (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 2, padding: "2px 0", whiteSpace: "nowrap" }}
          >
            <ICONS.terminalBox size={12} />
            {statusBar.os} : {statusBar.shell}
          </span>
        ))}
      {shown("git") && statusBar.git.branch != null && (
        <button
          type="button"
          onClick={onOpenGitDiff}
          aria-label={t("Open git diff")}
          data-cell-state={cellState}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            border: "none",
            borderRadius: "var(--radius-xs)",
            background: "transparent",
            color: "inherit",
            padding: "3px 6px",
            margin: "0 0 0 2px",
            font: "inherit",
            lineHeight: 1,
            cursor: "pointer",
            transition: "background-color 0.12s ease",
          }}
          onMouseEnter={(event) => {
            event.currentTarget.style.background = "var(--bg-hover)";
          }}
          onMouseLeave={(event) => {
            event.currentTarget.style.background = "transparent";
          }}
        >
          <ICONS.gitBranch size={12} />
          <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            {statusBar.git.branch}
            {statusBar.git.additions > 0 && (
              <span style={{ color: "var(--git-status-added)" }}>+{statusBar.git.additions}</span>
            )}
            {statusBar.git.deletions > 0 && (
              <span style={{ color: "var(--git-status-deleted)" }}>-{statusBar.git.deletions}</span>
            )}
          </span>
        </button>
      )}
      {shown("activeSessions") &&
        (onOpenActiveSession ? (
          <ActiveSessionsButton sessions={runningSessions} onOpenSession={onOpenActiveSession} />
        ) : (
          <span style={{ marginLeft: 8 }}>
            {t("Active sessions")}:{" "}
            <span style={{ color: runningSessions.length > 0 ? "var(--accent)" : "inherit" }}>
              {runningSessions.length}
            </span>
          </span>
        ))}
      {shown("channels") && (
        <span style={{ marginLeft: 8 }}>
          {t("WeChat connections")}: {statusBar.channels}
        </span>
      )}
      {shown("usage") && statusBar.session && usageItems(statusBar.session)}
      {shown("today") && (
        <span data-cell-state={cellState} style={{ marginLeft: "auto" }}>
          {today ? t("Today: {tokens} tokens · {cost}", { tokens: today.tokens, cost: today.cost }) : EMPTY_READING}
        </span>
      )}
    </div>
  );
}
