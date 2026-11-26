import { describe, expect, it } from "vitest";
import { aggregateCallMetrics } from "@/lib/shared/model-call-metrics";
import { summarizeTurnCallMetrics } from "@/lib/shared/turn-call-metrics";
import type { MessageCallMetrics } from "@/lib/shared/token-audit-types";
import type { AgentMessage } from "@/lib/shared/types";

function metrics(overrides: Partial<MessageCallMetrics> = {}): MessageCallMetrics {
  return {
    messageId: "m",
    status: "completed",
    ttftMs: 500,
    generationDurationMs: 2_000,
    generationTps: 60,
    outputTokens: 120,
    ...overrides,
  };
}

function assistant(
  timestamp: number,
  extra: Partial<Extract<AgentMessage, { role: "assistant" }>> = {},
): AgentMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text: "hi" }],
    model: "test-model",
    provider: "test-provider",
    timestamp,
    ...extra,
  };
}

function userMessage(timestamp: number): AgentMessage {
  return { role: "user", content: [{ type: "text", text: "go" }], timestamp };
}

describe("aggregateCallMetrics", () => {
  it("averages TTFT and weights TPS by generation tokens", () => {
    const aggregate = aggregateCallMetrics([
      metrics({ ttftMs: 400, generationDurationMs: 1_000, outputTokens: 100 }),
      metrics({ ttftMs: 800, generationDurationMs: 3_000, outputTokens: 300 }),
    ]);

    expect(aggregate).not.toBeNull();
    expect(aggregate?.avgTtftMs).toBe(600);
    expect(aggregate?.generationTps).toBe(100);
  });

  it("leaves failed calls out of the throughput window but keeps their TTFT", () => {
    const aggregate = aggregateCallMetrics([
      metrics({ ttftMs: 200, generationDurationMs: 1_000, outputTokens: 100 }),
      metrics({ status: "failed", ttftMs: 600, generationDurationMs: 2_000, outputTokens: 200 }),
    ]);

    expect(aggregate?.avgTtftMs).toBe(400);
    expect(aggregate?.generationTps).toBe(100);
  });

  it("ignores generation windows too short to measure", () => {
    const aggregate = aggregateCallMetrics([
      metrics({ generationDurationMs: 50, outputTokens: 5 }),
    ]);

    expect(aggregate?.generationTps).toBeNull();
    expect(aggregate?.avgTtftMs).toBe(500);
  });

  it("returns null for an empty call list", () => {
    expect(aggregateCallMetrics([])).toBeNull();
  });
});

describe("summarizeTurnCallMetrics", () => {
  const usage = (output: number) => ({
    input: 10,
    output,
    cacheRead: 4,
    cacheWrite: 2,
    cost: { input: 0.1, output: 0.2, cacheRead: 0.3, cacheWrite: 0.4, total: 1 },
  });

  it("folds every assistant call of a turn into the summary anchored on the user message", () => {
    const messages: AgentMessage[] = [
      userMessage(1_000),
      assistant(1_100, { usage: usage(100), durationMs: 1_000 }),
      assistant(1_200, { usage: usage(300), durationMs: 3_000 }),
    ];
    const map = new Map<string, readonly MessageCallMetrics[]>([
      ["1100", [metrics({ ttftMs: 400, generationDurationMs: 1_000, outputTokens: 100 })]],
      ["1200", [metrics({ ttftMs: 800, generationDurationMs: 3_000, outputTokens: 300 })]],
    ]);

    const summary = summarizeTurnCallMetrics(messages, map).get(0);
    expect(summary?.metrics?.avgTtftMs).toBe(600);
    expect(summary?.metrics?.generationTps).toBe(100);
    expect(summary?.usage?.output).toBe(400);
    expect(summary?.usage?.input).toBe(20);
    expect(summary?.usage?.cost.total).toBe(2);
    expect(summary?.durationMs).toBe(4_000);
  });

  it("keeps each turn's calls apart", () => {
    const messages: AgentMessage[] = [
      userMessage(1_000),
      assistant(1_100),
      userMessage(2_000),
      assistant(2_100),
    ];
    const map = new Map<string, readonly MessageCallMetrics[]>([
      ["1100", [metrics({ ttftMs: 100, generationDurationMs: 1_000, outputTokens: 100 })]],
      ["2100", [metrics({ ttftMs: 900, generationDurationMs: 1_000, outputTokens: 100 })]],
    ]);

    const summaries = summarizeTurnCallMetrics(messages, map);
    expect(summaries.get(0)?.metrics?.avgTtftMs).toBe(100);
    expect(summaries.get(2)?.metrics?.avgTtftMs).toBe(900);
  });

  it("reports nulls for a turn without assistant messages", () => {
    const summary = summarizeTurnCallMetrics([userMessage(1_000)], new Map()).get(0);
    expect(summary).toEqual({ metrics: null, usage: null, durationMs: null });
  });
});
