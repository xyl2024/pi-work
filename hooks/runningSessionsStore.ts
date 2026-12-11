"use client";

import { useMemo } from "react";
import { runningSessionsSnapshot, type RunningSessionsSnapshot } from "@/lib/shared/running-sessions";
import { useSessionStatus } from "@/lib/client/status-stream-hooks";

export function useRunningSessions(): RunningSessionsSnapshot {
  const status = useSessionStatus();
  return useMemo(() => runningSessionsSnapshot(status), [status]);
}
