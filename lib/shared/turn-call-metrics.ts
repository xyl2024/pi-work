import { aggregateCallMetrics, type CallMetricsAggregate } from "./model-call-metrics";
import type { MessageCallMetrics } from "./token-audit-types";
import type { AgentMessage, AssistantMessage } from "./types";

export type MessageUsage = NonNullable<AssistantMessage["usage"]>;

export interface TurnCallSummary {
  metrics: CallMetricsAggregate | null;
  usage: MessageUsage | null;
  durationMs: number | null;
}

function emptyUsage(): MessageUsage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

function addUsage(total: MessageUsage, usage: MessageUsage): void {
  total.input += usage.input;
  total.output += usage.output;
  total.cacheRead += usage.cacheRead;
  total.cacheWrite += usage.cacheWrite;
  total.cost.input += usage.cost.input;
  total.cost.output += usage.cost.output;
  total.cost.cacheRead += usage.cost.cacheRead;
  total.cost.cacheWrite += usage.cost.cacheWrite;
  total.cost.total += usage.cost.total;
}

export function summarizeTurnCallMetrics(
  messages: readonly AgentMessage[],
  metrics: ReadonlyMap<string, readonly MessageCallMetrics[]>,
): Map<number, TurnCallSummary> {
  const summaries = new Map<number, TurnCallSummary>();
  for (let anchor = 0; anchor < messages.length; anchor += 1) {
    if (messages[anchor]?.role !== "user") continue;
    let end = anchor + 1;
    while (end < messages.length && messages[end]?.role !== "user") end += 1;

    const calls: MessageCallMetrics[] = [];
    const usage = emptyUsage();
    let hasUsage = false;
    let durationMs = 0;
    let hasDuration = false;
    for (let index = anchor + 1; index < end; index += 1) {
      const message = messages[index];
      if (!message || message.role !== "assistant") continue;
      if (typeof message.timestamp === "number") {
        const rows = metrics.get(String(message.timestamp));
        if (rows) calls.push(...rows);
      }
      if (message.usage) {
        addUsage(usage, message.usage);
        hasUsage = true;
      }
      if (typeof message.durationMs === "number") {
        durationMs += message.durationMs;
        hasDuration = true;
      }
    }

    summaries.set(anchor, {
      metrics: aggregateCallMetrics(calls),
      usage: hasUsage ? usage : null,
      durationMs: hasDuration ? durationMs : null,
    });
  }
  return summaries;
}
