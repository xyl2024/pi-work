import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { SubagentTaskSummary } from "@/lib/shared/types";

const { SubagentSessionsButton } = await import("@/components/chat/SubagentSessionsButton");
const { I18nProvider } = await import("@/hooks/useI18n");
const { ToastProvider } = await import("@/components/ui/Toast");

function task(overrides: Partial<SubagentTaskSummary> = {}): SubagentTaskSummary {
  return {
    taskId: "task-1",
    childSessionId: "child-1",
    subagentName: "explorer",
    description: "look around",
    status: "running",
    origin: "tool",
    createdAt: 1_000,
    startedAt: 1_000,
    finishedAt: null,
    ...overrides,
  };
}

function render(tasks: SubagentTaskSummary[]): string {
  return renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(
        ToastProvider,
        null,
        createElement(SubagentSessionsButton, {
          parentSessionId: "parent-1",
          tasks,
          sessions: [],
          loading: false,
          error: false,
          onReload: () => {},
          onOpenSession: () => {},
        }),
      ),
    ),
  );
}

describe("subagent sessions button", () => {
  it("draws the task count on the trigger", () => {
    const markup = render([task(), task({ taskId: "task-2" })]);

    expect(markup).toContain(">2<");
    expect(markup).toContain("data-attention-pulse");
  });

  it("carries the count in its accessible name", () => {
    expect(render([task()])).toContain("SubAgent (1)");
  });

  it("draws no count while no task is listed", () => {
    const markup = render([]);

    expect(markup).not.toContain("data-attention-pulse");
    expect(markup).toContain("SubAgent (0)");
  });

  it("stops pulsing once every task finished", () => {
    const markup = render([task({ status: "completed", finishedAt: 2_000 })]);

    expect(markup).toContain(">1<");
    expect(markup).not.toContain("data-attention-pulse");
  });
});
