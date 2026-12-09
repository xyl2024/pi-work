"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
  createInstantSave,
  type InstantSave,
  type InstantSaveOptions,
  type InstantSaveSnapshot,
} from "@/lib/client/instant-save";

export function useInstantSaveValue<V>(saver: InstantSave<V>): InstantSaveSnapshot<V> {
  return useSyncExternalStore(saver.subscribe, saver.getSnapshot, saver.getSnapshot);
}

export interface InstantSaveBindingOptions<V> extends InstantSaveOptions<V> {
  stored?: V;
}

export interface InstantSaveBinding<V> extends InstantSaveSnapshot<V> {
  set: (value: V) => void;
  reset: (value: V) => void;
}

const objectIs = <V>(a: V, b: V): boolean => Object.is(a, b);

export function useInstantSave<V>(options: InstantSaveBindingOptions<V>): InstantSaveBinding<V> {
  const write = useRef(options.write);
  write.current = options.write;
  const report = useRef(options.report);
  report.current = options.report;
  const equals = useRef(options.equals ?? objectIs);
  equals.current = options.equals ?? objectIs;
  const initial = useRef(options.initial);
  const { debounceMs, stored } = options;

  const saver = useMemo(
    () =>
      createInstantSave<V>({
        initial: initial.current,
        write: (value) => write.current(value),
        report: (error) => report.current(error),
        debounceMs,
        equals: (a, b) => equals.current(a, b),
      }),
    [debounceMs],
  );

  const snapshot = useInstantSaveValue(saver);

  useEffect(() => {
    if (stored === undefined) return;
    if (snapshot.status !== "idle") return;
    if (!equals.current(snapshot.value, snapshot.confirmed)) return;
    if (equals.current(snapshot.value, stored)) return;
    saver.reset(stored);
  }, [saver, snapshot, stored]);

  useEffect(
    () => () => {
      void saver.flush().finally(() => saver.dispose());
    },
    [saver],
  );

  return {
    value: snapshot.value,
    confirmed: snapshot.confirmed,
    status: snapshot.status,
    set: saver.set,
    reset: saver.reset,
  };
}
