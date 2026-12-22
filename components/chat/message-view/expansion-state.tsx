"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

interface ExpansionStore {
  read(key: string): boolean | undefined;
  write(key: string, value: boolean): void;
  clear(): void;
}

function createExpansionStore(): ExpansionStore {
  const overrides = new Map<string, boolean>();
  return {
    read: (key) => overrides.get(key),
    write: (key, value) => {
      overrides.set(key, value);
    },
    clear: () => {
      overrides.clear();
    },
  };
}

const ExpansionStoreContext = createContext<ExpansionStore | null>(null);
const ExpansionScopeContext = createContext<string | null>(null);

export function ExpansionMemoryProvider({ children, resetKey }: { children: ReactNode; resetKey?: string }) {
  const storeRef = useRef<ExpansionStore | null>(null);
  if (storeRef.current === null) storeRef.current = createExpansionStore();
  const store = storeRef.current;
  const lastResetRef = useRef(resetKey);
  if (lastResetRef.current !== resetKey) {
    lastResetRef.current = resetKey;
    store.clear();
  }
  return <ExpansionStoreContext.Provider value={store}>{children}</ExpansionStoreContext.Provider>;
}

export function ExpansionScope({ id, children }: { id: string | null; children: ReactNode }) {
  const parent = useContext(ExpansionScopeContext);
  const scope = id === null ? parent : parent === null ? id : `${parent}/${id}`;
  return <ExpansionScopeContext.Provider value={scope}>{children}</ExpansionScopeContext.Provider>;
}

export function useExpansionState(
  key: string | null,
  initial: boolean | (() => boolean),
): [boolean, (next: boolean | ((previous: boolean) => boolean)) => void] {
  const store = useContext(ExpansionStoreContext);
  const scope = useContext(ExpansionScopeContext);
  const fullKey = store === null || key === null ? null : scope === null ? key : `${scope}/${key}`;
  const resolveInitial = () => (typeof initial === "function" ? initial() : initial);
  const [expanded, setExpandedState] = useState<boolean>(() => {
    const stored = fullKey !== null ? store?.read(fullKey) : undefined;
    return stored ?? resolveInitial();
  });
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const keyRef = useRef(fullKey);
  if (keyRef.current !== fullKey) {
    keyRef.current = fullKey;
    const stored = fullKey !== null ? store?.read(fullKey) : undefined;
    const next = stored ?? resolveInitial();
    expandedRef.current = next;
    setExpandedState(next);
  }
  const setExpanded = useCallback(
    (next: boolean | ((previous: boolean) => boolean)) => {
      const value = typeof next === "function" ? next(expandedRef.current) : next;
      expandedRef.current = value;
      const key = keyRef.current;
      if (key !== null) store?.write(key, value);
      setExpandedState(value);
    },
    [store],
  );
  return [expanded, setExpanded];
}
