"use client";

import { useCallback, useSyncExternalStore } from "react";
import { cwdTopic, type StatusTopic } from "@/lib/shared/status-stream";
import type { CwdStatus, GlobalStatus, SessionStatus } from "@/lib/shared/status-stream-types";
import {
  statusStream,
  type StatusStreamConnectionState,
} from "./status-stream";

function useStatusTopic<T>(topic: StatusTopic | null): T | undefined {
  const subscribe = useCallback(
    (listener: () => void) => (topic === null ? () => {} : statusStream.subscribe(topic, listener)),
    [topic],
  );
  const getSnapshot = useCallback(
    () => (topic === null ? undefined : statusStream.getSnapshot<T>(topic)),
    [topic],
  );
  const getServerSnapshot = useCallback(() => undefined, []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useGlobalStatus(): GlobalStatus | undefined {
  return useStatusTopic<GlobalStatus>("global");
}

export function useSessionStatus(): SessionStatus | undefined {
  return useStatusTopic<SessionStatus>("session");
}

export function useCwdStatus(cwd: string | null): CwdStatus | undefined {
  return useStatusTopic<CwdStatus>(cwd === null ? null : cwdTopic(cwd));
}

export function useStatusStreamConnection(): StatusStreamConnectionState {
  const subscribe = useCallback(
    (listener: () => void) => statusStream.subscribeConnection(listener),
    [],
  );
  const getServerSnapshot = useCallback((): StatusStreamConnectionState => "connecting", []);
  return useSyncExternalStore(subscribe, statusStream.getConnection, getServerSnapshot);
}
