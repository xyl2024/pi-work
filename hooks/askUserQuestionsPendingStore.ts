"use client";

import { useSyncExternalStore } from "react";
import {
  NO_PENDING_ASK_USER_QUESTIONS,
  pendingAskUserQuestionSessionIds,
  unansweredToolCallIds,
  withPendingAskUserQuestion,
  withSessionPendingAskUserQuestions,
  withoutPendingAskUserQuestion,
  type PendingAskUserQuestions,
} from "@/lib/shared/ask-user-questions-pending";
import type { AskUserQuestionsCardState } from "@/lib/shared/ask-user-questions-session";

interface PendingSnapshot {
  pending: PendingAskUserQuestions;
  sessionIds: ReadonlySet<string>;
}

const EMPTY_SNAPSHOT: PendingSnapshot = {
  pending: NO_PENDING_ASK_USER_QUESTIONS,
  sessionIds: new Set(),
};

let snapshot: PendingSnapshot = EMPTY_SNAPSHOT;

const listeners = new Set<() => void>();

function publish(pending: PendingAskUserQuestions): void {
  if (pending === snapshot.pending) return;
  snapshot = { pending, sessionIds: pendingAskUserQuestionSessionIds(pending) };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PendingSnapshot {
  return snapshot;
}

function getServerSnapshot(): PendingSnapshot {
  return EMPTY_SNAPSHOT;
}

export function markAskUserQuestionPending(sessionId: string, toolCallId: string): void {
  publish(withPendingAskUserQuestion(snapshot.pending, toolCallId, sessionId));
}

export function clearAskUserQuestionPending(toolCallId: string): void {
  publish(withoutPendingAskUserQuestion(snapshot.pending, toolCallId));
}

export function syncSessionAskUserQuestions(
  sessionId: string,
  cards: Iterable<AskUserQuestionsCardState>,
): void {
  publish(
    withSessionPendingAskUserQuestions(
      snapshot.pending,
      sessionId,
      unansweredToolCallIds(cards),
    ),
  );
}

export function usePendingAskUserQuestionSessionIds(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot).sessionIds;
}
