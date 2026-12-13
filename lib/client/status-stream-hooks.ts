"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cwdTopic, type StatusTopic } from "@/lib/shared/status-stream";
import type { CwdStatus, GlobalStatus, SessionStatus } from "@/lib/shared/status-stream-types";
import { statusStream, type StatusStreamConnectionState, type StatusStreamStore } from "./status-stream";
import { trackDerivedStatusValue, type StatusValuePicker } from "./status-stream-derived";

function useStatusTopic<T>(store: StatusStreamStore, topic: StatusTopic | null): T | undefined {
  const subscribe = useCallback(
    (listener: () => void) => (topic === null ? () => {} : store.subscribe(topic, listener)),
    [store, topic],
  );
  const getSnapshot = useCallback(() => (topic === null ? undefined : store.getSnapshot<T>(topic)), [store, topic]);
  const getServerSnapshot = useCallback(() => undefined, []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useStatusTopicOf<T>(store: StatusStreamStore, topic: StatusTopic | null): T | undefined {
  return useStatusTopic<T>(store, topic);
}

export function useStatusTopicRevision(topic: StatusTopic | null): number | null {
  const subscribe = useCallback(
    (listener: () => void) => (topic === null ? () => {} : statusStream.subscribe(topic, listener)),
    [topic],
  );
  const getSnapshot = useCallback(() => (topic === null ? null : statusStream.getRevision(topic)), [topic]);
  const getServerSnapshot = useCallback((): number | null => null, []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useGlobalStatus(): GlobalStatus | undefined {
  return useStatusTopic<GlobalStatus>(statusStream, "global");
}

export function useSessionStatus(): SessionStatus | undefined {
  return useStatusTopic<SessionStatus>(statusStream, "session");
}

export function useCwdStatus(cwd: string | null): CwdStatus | undefined {
  return useStatusTopic<CwdStatus>(statusStream, cwd === null ? null : cwdTopic(cwd));
}

export function useDerivedStatusValue<T, D>(
  store: StatusStreamStore,
  topic: StatusTopic | null,
  derive: StatusValuePicker<T, D>,
): D {
  const [value, setValue] = useState<D>(() => derive(undefined));
  const deriveRef = useRef(derive);
  deriveRef.current = derive;
  useEffect(() => {
    if (topic === null) return;
    return trackDerivedStatusValue<T, D>(store, topic, (snapshot) => deriveRef.current(snapshot), setValue);
  }, [store, topic]);
  return value;
}

export function useStatusStreamConnection(): StatusStreamConnectionState {
  const subscribe = useCallback((listener: () => void) => statusStream.subscribeConnection(listener), []);
  const getServerSnapshot = useCallback((): StatusStreamConnectionState => "connecting", []);
  return useSyncExternalStore(subscribe, statusStream.getConnection, getServerSnapshot);
}
