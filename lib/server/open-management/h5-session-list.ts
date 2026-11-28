import { isUserVisibleSession } from "@/lib/shared/session-visibility";
import {
  matchesSessionSources,
  sessionSourceOf,
  type SessionSourceKind,
} from "@/lib/shared/session-source-marker";
import { listAllSessionsHeaderOnly } from "@/lib/server/session-reader";
import { getRpcSession } from "@/lib/server/rpc-manager";
import { listSubagentChildSessionIds } from "@/lib/server/subagent-store";

export type H5SessionSummary = {
  id: string;
  cwd: string;
  name: string | null;
  created: string;
  modified: string;
  messageCount: number;
  firstMessage: string;
  source: SessionSourceKind;
  running: boolean;
};

export const H5_RESUMABLE_SOURCES: readonly SessionSourceKind[] = ["web", "h5"];

export async function listH5Sessions(cwd: string): Promise<H5SessionSummary[]> {
  const all = await listAllSessionsHeaderOnly();
  const subagentIds = new Set(listSubagentChildSessionIds());
  return all
    .filter((session) => session.cwd === cwd)
    .filter((session) => isUserVisibleSession(session, subagentIds))
    .filter((session) => matchesSessionSources(session.source, H5_RESUMABLE_SOURCES))
    .map((session) => ({
      id: session.id,
      cwd: session.cwd,
      name: session.name ?? null,
      created: session.created,
      modified: session.modified,
      messageCount: session.messageCount,
      firstMessage: session.firstMessage,
      source: sessionSourceOf(session.source),
      running: getRpcSession(session.id)?.isRunning() ?? false,
    }))
    .sort((a, b) => b.modified.localeCompare(a.modified));
}
