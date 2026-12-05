import { describe, expect, it, vi } from "vitest";
import {
  countBatchToolCalls,
  stopTurnAfterQuestions,
} from "@/lib/server/ask-user-questions-batch-stop";
import { ASK_USER_QUESTIONS_TOOL_NAME } from "@/lib/shared/ask-user-questions-tool-types";

function decide(overrides: Partial<Parameters<typeof stopTurnAfterQuestions>[0]> = {}) {
  const abort = vi.fn();
  const aborted = stopTurnAfterQuestions({
    toolName: ASK_USER_QUESTIONS_TOOL_NAME,
    isError: false,
    isTurnRunning: true,
    batchToolCallCount: 2,
    abort,
    ...overrides,
  });
  return { aborted, abort };
}

describe("mixed tool batches stop at the questions", () => {
  it("aborts the turn when the question shares its message with another tool", () => {
    const { aborted, abort } = decide();

    expect(aborted).toBe(true);
    expect(abort).toHaveBeenCalledTimes(1);
  });

  it("leaves a solo question call to the tool's own batch termination", () => {
    const { aborted, abort } = decide({ batchToolCallCount: 1 });

    expect(aborted).toBe(false);
    expect(abort).not.toHaveBeenCalled();
  });

  it("never touches batches that do not contain a question", () => {
    const { aborted, abort } = decide({ toolName: "bash" });

    expect(aborted).toBe(false);
    expect(abort).not.toHaveBeenCalled();
  });

  it("leaves failed question calls alone so the model can react to the error", () => {
    const { aborted, abort } = decide({ isError: true });

    expect(aborted).toBe(false);
    expect(abort).not.toHaveBeenCalled();
  });

  it("does not abort a turn that already ended", () => {
    const { aborted, abort } = decide({ isTurnRunning: false });

    expect(aborted).toBe(false);
    expect(abort).not.toHaveBeenCalled();
  });
});

describe("counting the tool calls of the current batch", () => {
  it("counts the tool calls of the last assistant message", () => {
    const messages = [
      { role: "user", content: [{ type: "text", text: "go" }] },
      {
        role: "assistant",
        content: [
          { type: "toolCall", toolName: "read" },
          { type: "toolCall", toolName: ASK_USER_QUESTIONS_TOOL_NAME },
        ],
      },
    ];

    expect(countBatchToolCalls(messages)).toBe(2);
  });

  it("reports a batch of one for a lone question call", () => {
    const messages = [
      {
        role: "assistant",
        content: [{ type: "toolCall", toolName: ASK_USER_QUESTIONS_TOOL_NAME }],
      },
    ];

    expect(countBatchToolCalls(messages)).toBe(1);
  });

  it("reads nothing out of a session without messages", () => {
    expect(countBatchToolCalls(undefined)).toBe(0);
  });
});
