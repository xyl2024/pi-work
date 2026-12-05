import { ASK_USER_QUESTIONS_TOOL_NAME } from "../shared/ask-user-questions-tool-types";
import type { AgentMessageStateLike } from "./pi-types";

export interface AskUserQuestionsBatchStopInput {
  toolName: string;
  isError: boolean;
  isTurnRunning: boolean;
  batchToolCallCount: number;
  abort: () => void;
}

export function stopTurnAfterQuestions({
  toolName,
  isError,
  isTurnRunning,
  batchToolCallCount,
  abort,
}: AskUserQuestionsBatchStopInput): boolean {
  if (toolName !== ASK_USER_QUESTIONS_TOOL_NAME) return false;
  if (isError) return false;
  if (!isTurnRunning) return false;
  if (batchToolCallCount <= 1) return false;
  abort();
  return true;
}

export function countBatchToolCalls(messages: readonly AgentMessageStateLike[] | undefined): number {
  const lastAssistant = [...(messages ?? [])].reverse().find((message) => message.role === "assistant");
  const content = lastAssistant?.content;
  if (!Array.isArray(content)) return 0;
  return content.filter((block) => {
    return typeof block === "object" && block !== null && (block as { type?: unknown }).type === "toolCall";
  }).length;
}
