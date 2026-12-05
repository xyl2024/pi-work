import type { AskUserQuestionsCardState } from "./ask-user-questions-session";

export type PendingAskUserQuestions = ReadonlyMap<string, string>;

export const NO_PENDING_ASK_USER_QUESTIONS: PendingAskUserQuestions = new Map();

export function withPendingAskUserQuestion(
  pending: PendingAskUserQuestions,
  toolCallId: string,
  sessionId: string,
): PendingAskUserQuestions {
  if (pending.get(toolCallId) === sessionId) return pending;
  const next = new Map(pending);
  next.set(toolCallId, sessionId);
  return next;
}

export function withoutPendingAskUserQuestion(
  pending: PendingAskUserQuestions,
  toolCallId: string,
): PendingAskUserQuestions {
  if (!pending.has(toolCallId)) return pending;
  const next = new Map(pending);
  next.delete(toolCallId);
  return next;
}

export function withSessionPendingAskUserQuestions(
  pending: PendingAskUserQuestions,
  sessionId: string,
  toolCallIds: Iterable<string>,
): PendingAskUserQuestions {
  const wanted = new Set(toolCallIds);
  const next = new Map<string, string>();
  for (const [toolCallId, owner] of pending) {
    if (owner === sessionId) continue;
    next.set(toolCallId, owner);
  }
  for (const toolCallId of wanted) next.set(toolCallId, sessionId);
  if (next.size !== pending.size) return next;
  for (const [toolCallId, owner] of next) {
    if (pending.get(toolCallId) !== owner) return next;
  }
  return pending;
}

export function unansweredToolCallIds(
  cards: Iterable<AskUserQuestionsCardState>,
): string[] {
  const ids: string[] = [];
  for (const card of cards) {
    if (card.answer === null) ids.push(card.toolCallId);
  }
  return ids;
}

export function pendingAskUserQuestionSessionIds(
  pending: PendingAskUserQuestions,
): ReadonlySet<string> {
  return new Set(pending.values());
}
