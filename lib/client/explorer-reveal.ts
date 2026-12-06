"use client";

import { useSyncExternalStore } from "react";

export interface ExplorerReveal {
  readonly path: string;
  readonly nonce: number;
}

let current: ExplorerReveal | null = null;
let nonce = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): ExplorerReveal | null {
  return current;
}

export function requestExplorerReveal(path: string): void {
  nonce += 1;
  current = { path, nonce };
  for (const listener of listeners) listener();
}

export function useExplorerReveal(): ExplorerReveal | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
