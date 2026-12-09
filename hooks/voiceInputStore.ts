"use client";

import { useSyncExternalStore } from "react";
import type { VoiceInputPhase } from "@/lib/shared/voice-input";

export interface VoiceInputEntry {
  phase: VoiceInputPhase;
  elapsedMs: number;
  level: number;
  disabled: boolean;
  onToggle: () => void;
}

let state: VoiceInputEntry | null = null;
let ownerId: string | null = null;
const listeners = new Set<() => void>();

function sameEntry(a: VoiceInputEntry | null, b: VoiceInputEntry | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.phase === b.phase &&
    a.elapsedMs === b.elapsedMs &&
    a.level === b.level &&
    a.disabled === b.disabled
  );
}

export function setVoiceInputEntry(next: VoiceInputEntry | null, nextOwnerId?: string): void {
  if (next === null && nextOwnerId && ownerId !== nextOwnerId) return;
  const nextOwner = next === null ? null : nextOwnerId ?? ownerId;
  if (sameEntry(state, next) && ownerId === nextOwner) return;
  state = next;
  ownerId = nextOwner;
  for (const listener of listeners) listener();
}

export function useVoiceInputEntry(): VoiceInputEntry | null {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    () => state,
    () => null,
  );
}
