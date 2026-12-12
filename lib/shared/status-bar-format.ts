import { formatTps, formatTtft } from "./model-call-metrics";
import type { SessionUsageSummary } from "./token-audit-types";
import type { GlobalTodayUsage } from "./status-stream-types";

export const EMPTY_READING = "—";

export interface StatusBarSnapshot {
  os: string;
  shell: string;
  session: SessionUsageSummary | null;
}

export type SessionUsageKey = "in" | "out" | "total" | "cost" | "cache" | "ttft" | "tps";

export interface SessionUsageEntry {
  key: SessionUsageKey;
  labelKey: string;
  titleKey: string;
  value: string;
}

export function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_048_576) return `${(tokens / 1_048_576).toFixed(2)}M`;
  if (tokens >= 1024) return `${(tokens / 1024).toFixed(1)}k`;
  return String(Math.round(tokens));
}

const TOKEN_GROUP_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function formatTodayTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens < 0) return "0";
  return TOKEN_GROUP_FORMAT.format(Math.round(tokens));
}

export type TodayUsageReading = {
  tokens: string;
  cost: string;
};

export function todayUsageReading(
  today: GlobalTodayUsage | null,
  formatCost: (usd: number) => string,
): TodayUsageReading {
  if (!today) return { tokens: EMPTY_READING, cost: EMPTY_READING };
  return { tokens: formatTodayTokens(today.tokens), cost: formatCost(today.cost) };
}

export function formatCacheHitRate(rate: number | null): string {
  return rate === null ? EMPTY_READING : `${Math.round(rate * 100)}%`;
}

export function hasSessionUsage(usage: SessionUsageSummary): boolean {
  return !(
    usage.totalTokens === 0 &&
    usage.costTotal === 0 &&
    usage.avgTtftMs === null &&
    usage.avgGenerationTps === null
  );
}

export function sessionUsageEntries(
  usage: SessionUsageSummary,
  formatCost: (usd: number) => string,
): SessionUsageEntry[] {
  return [
    {
      key: "in",
      labelKey: "In",
      titleKey: "Input tokens with cache",
      value: formatTokenCount(usage.inputTokensWithCache),
    },
    {
      key: "out",
      labelKey: "Out",
      titleKey: "Output tokens",
      value: formatTokenCount(usage.outputTokens),
    },
    {
      key: "total",
      labelKey: "Total",
      titleKey: "Total tokens",
      value: formatTokenCount(usage.totalTokens),
    },
    {
      key: "cost",
      labelKey: "Cost",
      titleKey: "Total cost",
      value: formatCost(usage.costTotal),
    },
    {
      key: "cache",
      labelKey: "Cache",
      titleKey: "Cache hit rate",
      value: formatCacheHitRate(usage.cacheHitRate),
    },
    {
      key: "ttft",
      labelKey: "TTFT",
      titleKey: "Avg TTFT",
      value: usage.avgTtftMs === null ? EMPTY_READING : formatTtft(usage.avgTtftMs),
    },
    {
      key: "tps",
      labelKey: "TPS",
      titleKey: "Avg TPS",
      value: usage.avgGenerationTps === null ? EMPTY_READING : formatTps(usage.avgGenerationTps),
    },
  ];
}
