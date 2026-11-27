import type { CallSource, CallStatus, MessageCallMetrics } from "./token-audit-types";

export const MIN_GENERATION_WINDOW_MS = 200;

const CALL_SOURCES = new Set<CallSource>([
  "user",
  "scheduled",
  "subagent",
  "h5",
  "direct",
  "btw",
  "unknown",
]);

export function isCallSource(value: string | null | undefined): value is CallSource {
  return typeof value === "string" && CALL_SOURCES.has(value as CallSource);
}

export interface CallMetricFacts {
  status: CallStatus;
  outputTokens: number | null;
  generationDurationMs: number | null;
  durationMs: number | null;
}

export interface CallThroughput {
  generationTps: number | null;
  endToEndTps: number | null;
}

export function isValidTokenCount(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function isValidDurationMs(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function formatTtft(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  return `${seconds.toFixed(seconds < 10 ? 2 : 1)}s`;
}

export function formatTps(tps: number): string {
  return tps >= 100 ? tps.toFixed(0) : tps.toFixed(1);
}

export function deriveCallThroughput(facts: CallMetricFacts): CallThroughput {
  const completed = facts.status === "completed";
  const tokens = facts.outputTokens;
  const hasUsage = isValidTokenCount(tokens);
  const generationTps =
    completed && hasUsage && isValidDurationMs(facts.generationDurationMs)
      ? (tokens * 1000) / facts.generationDurationMs
      : null;
  const endToEndTps =
    completed && hasUsage && isValidDurationMs(facts.durationMs)
      ? (tokens * 1000) / facts.durationMs
      : null;
  return { generationTps, endToEndTps };
}

export interface CallMetricsAggregate {
  avgTtftMs: number | null;
  generationTps: number | null;
}

export function aggregateCallMetrics(
  calls: readonly MessageCallMetrics[],
): CallMetricsAggregate | null {
  if (calls.length === 0) return null;
  let ttftSum = 0;
  let ttftCount = 0;
  let tokens = 0;
  let durationMs = 0;
  for (const call of calls) {
    if (typeof call.ttftMs === "number" && Number.isFinite(call.ttftMs) && call.ttftMs >= 0) {
      ttftSum += call.ttftMs;
      ttftCount += 1;
    }
    if (call.status !== "completed") continue;
    if (!isValidTokenCount(call.outputTokens)) continue;
    if (
      typeof call.generationDurationMs !== "number" ||
      call.generationDurationMs < MIN_GENERATION_WINDOW_MS
    ) {
      continue;
    }
    tokens += call.outputTokens;
    durationMs += call.generationDurationMs;
  }
  return {
    avgTtftMs: ttftCount > 0 ? ttftSum / ttftCount : null,
    generationTps: durationMs > 0 ? (tokens * 1000) / durationMs : null,
  };
}
