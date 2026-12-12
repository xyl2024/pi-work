import type { AskUserQuestionsCardState } from "./ask-user-questions-session";

export type PendingAskUserQuestions = ReadonlyMap<string, string>;

export const NO_PENDING_ASK_USER_QUESTIONS: PendingAskUserQuestions = new Map();

function sameEntries(left: PendingAskUserQuestions, right: PendingAskUserQuestions): boolean {
  if (left.size !== right.size) return false;
  for (const [toolCallId, sessionId] of left) {
    if (right.get(toolCallId) !== sessionId) return false;
  }
  return true;
}

export function withPendingAskUserQuestion(
  pending: PendingAskUserQuestions,
  toolCallId: string,
  sessionId: string,
): PendingAskUserQuestions {
  if (pending.get(toolCallId) === sessionId) return pending;
  return new Map(pending).set(toolCallId, sessionId);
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
  const next = new Map<string, string>();
  for (const [toolCallId, owner] of pending) {
    if (owner !== sessionId) next.set(toolCallId, owner);
  }
  for (const toolCallId of toolCallIds) next.set(toolCallId, sessionId);
  return sameEntries(next, pending) ? pending : next;
}

export function withoutSessionPendingAskUserQuestions(
  pending: PendingAskUserQuestions,
  sessionId: string,
): PendingAskUserQuestions {
  let dropped = false;
  const next = new Map<string, string>();
  for (const [toolCallId, owner] of pending) {
    if (owner === sessionId) {
      dropped = true;
      continue;
    }
    next.set(toolCallId, owner);
  }
  return dropped ? next : pending;
}

export function pendingQuestionToolCallIds(
  cards: Iterable<AskUserQuestionsCardState>,
  latestUserMessageAt: number | null,
): string[] {
  const ids: string[] = [];
  for (const card of cards) {
    if (card.answer !== null) continue;
    if (latestUserMessageAt !== null && latestUserMessageAt > card.timestamp) continue;
    ids.push(card.toolCallId);
  }
  return ids;
}

export function pendingAskUserQuestionSessionIds(pending: PendingAskUserQuestions): ReadonlySet<string> {
  return new Set(pending.values());
}
