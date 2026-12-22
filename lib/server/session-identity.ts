import { getRpcSession } from "./session-registry";
import { isScheduledRunSession, listScheduledRunSessionIds } from "./scheduler/store";
import {
  getSubagentTaskByChildSessionId,
  hasSubagentStore,
  listSubagentChildSessionIds,
  type SubagentTask,
} from "./subagent-store";

export interface BackgroundSessionIdentity {
  subagentTask: SubagentTask | null;
  scheduled: boolean;
}

export function resolveBackgroundSessionIdentity(sessionId: string): BackgroundSessionIdentity {
  return {
    subagentTask: hasSubagentStore() ? getSubagentTaskByChildSessionId(sessionId) : null,
    scheduled: isScheduledRunSession(sessionId),
  };
}

export function resolveSessionBackground(sessionId: string): boolean {
  const live = getRpcSession(sessionId);
  if (live?.isAlive()) return live.isBackgroundSession;
  const identity = resolveBackgroundSessionIdentity(sessionId);
  return identity.subagentTask !== null || identity.scheduled;
}

export function resolveSessionBackgrounds(sessionIds: readonly string[]): Record<string, boolean> {
  const subagentIds = new Set(listSubagentChildSessionIds());
  const scheduledIds = listScheduledRunSessionIds();
  const out: Record<string, boolean> = {};
  for (const sessionId of sessionIds) {
    const live = getRpcSession(sessionId);
    out[sessionId] = live?.isAlive()
      ? live.isBackgroundSession
      : subagentIds.has(sessionId) || scheduledIds.has(sessionId);
  }
  return out;
}

export function sessionBackgroundFields(background: boolean): { background?: boolean } {
  return background ? { background: true } : {};
}
