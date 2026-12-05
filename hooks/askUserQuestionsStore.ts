"use client";

import { useSyncExternalStore } from "react";
import type { AskUserQuestion } from "@/lib/shared/ask-user-questions-tool-types";
import { isContentEqual } from "@/lib/client/shallowEqual";

export interface PendingAskUserQuestions {
  sessionId: string;
  toolCallId: string;
  questions: AskUserQuestion[];
  ts: number;
}

interface State {
  pending: Map<string, PendingAskUserQuestions>;
}

let state: State = { pending: new Map() };
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function setState(next: State) {
  state = next;
  emit();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getSnapshot(): State {
  return state;
}

function getServerSnapshot(): State {
  return EMPTY;
}

const EMPTY: State = { pending: new Map() };

export function useAllPendingAskUserQuestions(): readonly PendingAskUserQuestions[] {
  const s = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return Array.from(s.pending.values());
}

export function usePendingAskUserQuestions(
  sessionId: string | null,
): PendingAskUserQuestions | null {
  const s = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (!sessionId) return null;
  return s.pending.get(sessionId) ?? null;
}

export function getPendingAskUserQuestions(
  sessionId: string,
): PendingAskUserQuestions | null {
  return state.pending.get(sessionId) ?? null;
}

export function setPendingAskUserQuestions(
  sessionId: string,
  entry: Omit<PendingAskUserQuestions, "sessionId">,
): void {
  const fullEntry: PendingAskUserQuestions = { ...entry, sessionId };
  const cur = state.pending.get(sessionId);
  if (
    cur &&
    cur.toolCallId === fullEntry.toolCallId &&
    isContentEqual(cur.questions, fullEntry.questions) &&
    cur.ts === fullEntry.ts
  ) {
    return;
  }
  const pending = new Map(state.pending);
  pending.set(sessionId, fullEntry);
  setState({ pending });
}

export function clearPendingAskUserQuestions(sessionId: string): void {
  if (!state.pending.has(sessionId)) return;
  const pending = new Map(state.pending);
  pending.delete(sessionId);
  setState({ pending });
}
