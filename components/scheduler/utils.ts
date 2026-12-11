import type { Locale } from "@/lib/shared/i18n-dict";
import type { TaskRun, TaskRunStatus } from "@/lib/shared/scheduler";

export function formatRelative(now: number, ts: number | null, locale: Locale = "zh"): string {
  if (ts === null || !Number.isFinite(ts)) return "—";
  const diffMs = ts - now;
  const abs = Math.abs(diffMs);
  const past = diffMs < 0;

  if (abs < 30_000) return past ? (locale === "zh" ? "刚刚" : "just now") : locale === "zh" ? "即将" : "in a moment";

  const sec = Math.round(abs / 1000);
  if (sec < 60)
    return past
      ? locale === "zh"
        ? `${sec} 秒前`
        : `${sec} seconds ago`
      : locale === "zh"
        ? `${sec} 秒后`
        : `in ${sec} seconds`;

  const min = Math.round(sec / 60);
  if (min < 60)
    return past
      ? locale === "zh"
        ? `${min} 分钟前`
        : `${min} minutes ago`
      : locale === "zh"
        ? `${min} 分钟后`
        : `in ${min} minutes`;

  const hr = Math.round(min / 60);
  if (hr < 24)
    return past
      ? locale === "zh"
        ? `${hr} 小时前`
        : `${hr} hours ago`
      : locale === "zh"
        ? `${hr} 小时后`
        : `in ${hr} hours`;

  const day = Math.round(hr / 24);
  if (day < 7)
    return past
      ? locale === "zh"
        ? `${day} 天前`
        : `${day} days ago`
      : locale === "zh"
        ? `${day} 天后`
        : `in ${day} days`;

  return new Date(ts).toLocaleString();
}

export function formatCompactRelative(now: number, ts: number | null, locale: Locale = "zh"): string {
  if (ts === null || !Number.isFinite(ts)) return "—";
  const diffMs = ts - now;
  const abs = Math.abs(diffMs);
  const past = diffMs < 0;
  if (abs < 30_000) return past ? (locale === "zh" ? "刚刚" : "now") : locale === "zh" ? "即将" : "soon";

  const min = Math.round(abs / 60_000);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min - hr * 60;
  if (hr < 24) return remMin > 0 ? `${hr}h${remMin}m` : `${hr}h`;
  const day = Math.floor(hr / 24);
  const remHr = hr - day * 24;
  if (day < 7) return remHr > 0 ? `${day}d${remHr}h` : `${day}d`;
  return new Date(ts).toLocaleDateString();
}

export function formatDuration(ms: number | null): string | null {
  if (ms === null || !Number.isFinite(ms)) return null;
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const remS = Math.round(s - m * 60);
  return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
}

export interface TaskRunStats {
  total: number;
  success: number;
  failed: number;
  timedOut: number;
  interrupted: number;
  successRate: number;
  avgDurationMs: number | null;
  lastSuccessAt: number | null;
  lastFailedAt: number | null;
}

export function computeStats(runs: TaskRun[]): TaskRunStats {
  let total = 0;
  let success = 0;
  let error = 0;
  let timeout = 0;
  let interrupted = 0;
  let durSum = 0;
  let durCount = 0;
  let lastSuccessAt: number | null = null;
  let lastFailedAt: number | null = null;

  for (const r of runs) {
    total++;
    if (r.status === "running") continue;
    if (r.status === "success") {
      success++;
      if (lastSuccessAt === null || r.startedAt > lastSuccessAt) lastSuccessAt = r.startedAt;
    } else if (r.status === "error") {
      error++;
      if (lastFailedAt === null || r.startedAt > lastFailedAt) lastFailedAt = r.startedAt;
    } else if (r.status === "timeout") {
      timeout++;
      if (lastFailedAt === null || r.startedAt > lastFailedAt) lastFailedAt = r.startedAt;
    } else if (r.status === "interrupted") {
      interrupted++;
      if (lastFailedAt === null || r.startedAt > lastFailedAt) lastFailedAt = r.startedAt;
    }
    if (r.durationMs !== null) {
      durSum += r.durationMs;
      durCount++;
    }
  }

  const completed = success + error + timeout + interrupted;
  return {
    total,
    success,
    failed: error + timeout + interrupted,
    timedOut: timeout,
    interrupted,
    successRate: completed === 0 ? 0 : success / completed,
    avgDurationMs: durCount === 0 ? null : Math.round(durSum / durCount),
    lastSuccessAt,
    lastFailedAt,
  };
}

export type StatusVariant = TaskRunStatus | "paused" | "disabled" | "enabled" | "done";

export function statusVar(s: StatusVariant | null): { fg: string; bg: string } {
  switch (s) {
    case "running":
      return { fg: "var(--info)", bg: "var(--info-bg)" };
    case "success":
      return { fg: "var(--success)", bg: "var(--success-bg)" };
    case "error":
      return { fg: "var(--error)", bg: "var(--error-bg)" };
    case "timeout":
      return { fg: "var(--warning)", bg: "var(--warning-bg)" };
    case "interrupted":
      return { fg: "var(--warning)", bg: "var(--warning-bg)" };
    case "paused":
      return { fg: "var(--text-muted)", bg: "var(--bg-subtle)" };
    case "disabled":
      return { fg: "var(--text-muted)", bg: "var(--bg-subtle)" };
    case "enabled":
      return { fg: "var(--success)", bg: "var(--success-bg)" };
    case "done":
      return { fg: "var(--text-muted)", bg: "var(--bg-subtle)" };
    default:
      return { fg: "var(--text-muted)", bg: "var(--bg-subtle)" };
  }
}
