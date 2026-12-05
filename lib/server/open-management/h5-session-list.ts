import { isUserVisibleSession } from "@/lib/shared/session-visibility";
import {
  matchesSessionSources,
  sessionSourceOf,
  type SessionSourceKind,
} from "@/lib/shared/session-source-marker";
import { listAllSessionsHeaderOnly } from "@/lib/server/session-reader";
import { getRpcSession } from "@/lib/server/session-registry";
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

export async function listH5Sessions(
  cwd: string,
  requested?: readonly SessionSourceKind[] | null,
): Promise<H5SessionSummary[]> {
  const sources = requested?.length
    ? H5_RESUMABLE_SOURCES.filter((kind) => requested.includes(kind))
    : H5_RESUMABLE_SOURCES;
  const all = await listAllSessionsHeaderOnly();
  const subagentIds = new Set(listSubagentChildSessionIds());
  return all
    .filter((session) => session.cwd === cwd)
    .filter((session) => isUserVisibleSession(session, subagentIds))
    .filter((session) => matchesSessionSources(session.source, sources))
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
