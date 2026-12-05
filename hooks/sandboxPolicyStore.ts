"use client";

import { useSyncExternalStore } from "react";
import {
  DEFAULT_SANDBOX_POLICY,
  type SandboxPolicy,
} from "@/lib/shared/sandbox-policy";

export interface SessionSandboxState {
  policy: SandboxPolicy;
  background: boolean;
}

type State = ReadonlyMap<string, SessionSandboxState>;

let state: State = new Map();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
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

const EMPTY: State = new Map();
function getServerSnapshot(): State {
  return EMPTY;
}

export function setSessionSandboxPolicy(
  sessionId: string,
  policy: SandboxPolicy,
  background = false,
): void {
  if (!sessionId) return;
  const existing = state.get(sessionId);
  if (
    existing
    && existing.policy.mode === policy.mode
    && existing.policy.approval === policy.approval
    && existing.background === background
  ) return;
  const next = new Map(state);
  next.set(sessionId, { policy, background });
  state = next;
  emit();
}

export function useSessionSandboxPolicy(
  sessionId: string | null,
  fallbackPolicy: SandboxPolicy = DEFAULT_SANDBOX_POLICY,
  fallbackBackground = false,
): SessionSandboxState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (!sessionId) {
    return { policy: DEFAULT_SANDBOX_POLICY, background: false };
  }
  return snapshot.get(sessionId) ?? { policy: fallbackPolicy, background: fallbackBackground };
}
