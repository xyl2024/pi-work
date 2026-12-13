"use client";

import type { StatusTopic } from "@/lib/shared/status-stream";
import type { StatusStreamStore } from "./status-stream";

export type StatusValuePicker<T, D> = (snapshot: T | undefined) => D;

export function trackDerivedStatusValue<T, D>(
  store: StatusStreamStore,
  topic: StatusTopic,
  derive: StatusValuePicker<T, D>,
  onChange: (value: D) => void,
): () => void {
  let lastValue = derive(undefined);
  let lastRevision: number | null = null;
  let forceNext = false;

  function evaluate(): void {
    const value = derive(store.getSnapshot<T>(topic));
    if (Object.is(value, lastValue) && !forceNext) return;
    lastValue = value;
    forceNext = false;
    onChange(value);
  }

  const stopConnection = store.subscribeConnection(() => {
    if (lastRevision !== null) forceNext = true;
  });

  const stopTopic = store.subscribe(topic, () => {
    lastRevision = store.getRevision(topic);
    evaluate();
  });

  return () => {
    stopTopic();
    stopConnection();
  };
}
