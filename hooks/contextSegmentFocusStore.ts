"use client";

import { useSyncExternalStore } from "react";

export interface ContextSegmentFocusRequest {
  token: number;
  segmentId: string;
}

let request: ContextSegmentFocusRequest | null = null;
let nextToken = 0;
const listeners = new Set<() => void>();

export function requestContextSegmentFocus(segmentId: string) {
  request = { token: ++nextToken, segmentId };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return request;
}

export function useContextSegmentFocusRequest(): ContextSegmentFocusRequest | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
