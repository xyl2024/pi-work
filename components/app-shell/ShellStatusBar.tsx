"use client";

import type { ReactNode } from "react";
import { Tooltip } from "../ui/Tooltip";
import { ICONS } from "../ui/icons";
import { ActiveSessionsButton } from "./ActiveSessionsButton";
import { useFormatCurrency } from "@/hooks/useFormatCurrency";
import { useI18n } from "@/hooks/useI18n";
import { formatTtft, formatTps } from "@/lib/shared/model-call-metrics";
import type { ActiveSessionRow } from "@/lib/shared/running-sessions";
import type { ShellLayoutSizes } from "@/lib/shared/shell-layout";
import type { SessionUsageSummary } from "@/lib/shared/token-audit-types";
import type { GitWorkingSummary } from "@/lib/shared/git-summary";

export interface ShellStatusBarData {
  os: string;
  shell: string;
  channels: number;
  git: GitWorkingSummary;
  today: { tokens: number; cost: number };
  session: SessionUsageSummary | null;
}

export type ShellStatusBarItem =
  | "machine"
  | "git"
  | "activeSessions"
  | "channels"
  | "usage"
  | "today";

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

function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_048_576) return `${(tokens / 1_048_576).toFixed(2)}M`;
  if (tokens >= 1024) return `${(tokens / 1024).toFixed(1)}k`;
  return String(Math.round(tokens));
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
  const shown = (item: ShellStatusBarItem): boolean => items.includes(item);

  const usageItems = (usage: SessionUsageSummary): ReactNode => {
    if (
      usage.totalTokens === 0 &&
      usage.costTotal === 0 &&
      usage.avgTtftMs === null &&
      usage.avgGenerationTps === null
    ) {
      return null;
    }
    const items: Array<{ key: string; title: string; label: string; value: string }> = [
      { key: "in", title: t("Input tokens with cache"), label: t("In"), value: formatTokenCount(usage.inputTokensWithCache) },
      { key: "out", title: t("Output tokens"), label: t("Out"), value: formatTokenCount(usage.outputTokens) },
      { key: "total", title: t("Total tokens"), label: t("Total"), value: formatTokenCount(usage.totalTokens) },
      { key: "cost", title: t("Total cost"), label: t("Cost"), value: formatCost(usage.costTotal) },
      {
        key: "cache",
        title: t("Cache hit rate"),
        label: t("Cache"),
        value: usage.cacheHitRate === null ? "—" : `${Math.round(usage.cacheHitRate * 100)}%`,
      },
      {
        key: "ttft",
        title: t("Avg TTFT"),
        label: t("TTFT"),
        value: usage.avgTtftMs === null ? "—" : formatTtft(usage.avgTtftMs),
      },
      {
        key: "tps",
        title: t("Avg TPS"),
        label: t("TPS"),
        value: usage.avgGenerationTps === null ? "—" : formatTps(usage.avgGenerationTps),
      },
    ];
    return items.map((item) => (
      <Tooltip key={item.key} content={item.title}>
        <span style={{ marginLeft: 8, whiteSpace: "nowrap" }}>
          {item.label} {item.value}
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
        color: "var(--text-dim)",
        fontSize: 11,
        lineHeight: 1,
        height: sizes.statusBarHeight,
        marginTop: 2,
        overflow: "hidden",
      }}
    >
      {shown("machine") && (onToggleTerminal ? <button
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
          color: terminalOpen ? "var(--accent)" : "inherit",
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
      </button> : (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 2, padding: "2px 0", whiteSpace: "nowrap" }}>
          <ICONS.terminalBox size={12} />
          {statusBar.os} : {statusBar.shell}
        </span>
      ))}
      {shown("git") && statusBar.git.branch != null && (
        <button
          type="button"
          onClick={onOpenGitDiff}
          aria-label={t("Open git diff")}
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
      {shown("activeSessions") && (onOpenActiveSession ? (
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
          {t("Channels")}: {statusBar.channels}
        </span>
      )}
      {shown("usage") && statusBar.session && usageItems(statusBar.session)}
      {shown("today") && (
        <span style={{ marginLeft: "auto" }}>
          Today: {statusBar.today.tokens.toString().replace(/\B(?=(\d{4})+(?!\d))/g, ",")} tokens $
          {statusBar.today.cost.toFixed(4)}
        </span>
      )}
    </div>
  );
}
