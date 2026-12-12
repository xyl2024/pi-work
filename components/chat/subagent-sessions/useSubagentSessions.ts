"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { hasUnfinishedSubagentTask } from "@/lib/shared/subagent-task-duration";
import { useSessionStatus } from "@/lib/client/status-stream-hooks";
import type { SessionStatus } from "@/lib/shared/status-stream-types";
import type { SubagentSessionStatsView, SubagentTaskSummary } from "@/lib/shared/types";

export interface SubagentSessionsState {
  tasks: SubagentTaskSummary[];
  sessions: SubagentSessionStatsView[];
  loading: boolean;
  error: boolean;
  reload: () => Promise<void>;
}

export function useSubagentSessions(parentSessionId: string | null, refreshKey: number): SubagentSessionsState {
  const [tasks, setTasks] = useState<SubagentTaskSummary[]>([]);
  const [sessions, setSessions] = useState<SubagentSessionStatsView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const loadedRef = useRef(false);
  const lastRefreshKeyRef = useRef(refreshKey);
  const previousParentSessionIdRef = useRef<string | null>(null);

  const reload = useCallback(async () => {
    if (!parentSessionId) return;
    if (!loadedRef.current) setLoading(true);
    try {
      const response = await fetch(`/api/sessions/${encodeURIComponent(parentSessionId)}/subagents`, {
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as {
        tasks?: SubagentTaskSummary[];
        sessions?: SubagentSessionStatsView[];
      };
      setTasks(Array.isArray(data.tasks) ? data.tasks : []);
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
      setError(false);
      loadedRef.current = true;
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [parentSessionId]);

  useEffect(() => {
    const sessionChanged = previousParentSessionIdRef.current !== parentSessionId;
    previousParentSessionIdRef.current = parentSessionId;

    if (sessionChanged) {
      setTasks([]);
      setSessions([]);
      setError(false);
      loadedRef.current = false;
      lastRefreshKeyRef.current = refreshKey;
      if (parentSessionId) void reload();
      return;
    }

    if (lastRefreshKeyRef.current !== refreshKey) {
      lastRefreshKeyRef.current = refreshKey;
      if (parentSessionId) void reload();
    }
  }, [parentSessionId, refreshKey, reload]);

  const hasUnfinishedTask = hasUnfinishedSubagentTask(tasks);
  const sessionStatus = useSessionStatus();
  const sessionFramesRef = useRef<SessionStatus | undefined>(undefined);

  useEffect(() => {
    if (sessionStatus === undefined || sessionFramesRef.current === sessionStatus) return;
    sessionFramesRef.current = sessionStatus;
    if (!parentSessionId || !hasUnfinishedTask) return;
    void reload();
  }, [hasUnfinishedTask, parentSessionId, reload, sessionStatus]);

  return { tasks, sessions, loading, error, reload };
}
