"use client";

import { useSyncExternalStore } from "react";
import type { SessionSource, SessionSourceState } from "@/lib/shared/session-source";
import {
  EMPTY_STREAMING_SNAPSHOT,
  type SessionStreamingSnapshot,
} from "@/lib/shared/streaming-snapshot";

export function useSessionSourceState(source: SessionSource): SessionSourceState {
  return useSyncExternalStore(source.subscribe, source.getState, source.getState);
}

export function useSessionStreaming<T>(
  source: SessionSource,
  select: (snapshot: SessionStreamingSnapshot) => T,
): T {
  return useSyncExternalStore(
    source.streaming.subscribe,
    () => select(source.streaming.getSnapshot()),
    () => select(EMPTY_STREAMING_SNAPSHOT),
  );
}
