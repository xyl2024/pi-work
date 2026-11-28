import type { SessionInfo, Workspace, WorkspacesResponse } from "@/lib/shared/types";
import type { SessionSourceKind } from "@/lib/shared/session-source-marker";
import { localSessionDay, matchesSessionDate } from "@/lib/shared/session-date-filter";
import type {
  SessionListQuery,
  SessionListSource,
  SessionPage,
} from "./session-list-source";

export interface H5SessionRow {
  id: string;
  cwd: string;
  name: string | null;
  created: string;
  modified: string;
  messageCount: number;
  firstMessage: string;
  source: SessionSourceKind;
  running: boolean;
}

function toSessionInfo(row: H5SessionRow): SessionInfo {
  return {
    path: "",
    id: row.id,
    cwd: row.cwd,
    name: row.name ?? "",
    created: row.created,
    modified: row.modified,
    messageCount: row.messageCount,
    firstMessage: row.firstMessage,
    running: row.running,
  };
}

function today(rows: readonly H5SessionRow[]): SessionInfo[] {
  const range = localSessionDay(new Date());
  return rows
    .filter((row) => matchesSessionDate(row.modified, range))
    .map(toSessionInfo);
}

function workspaceOf(cwd: string, rows: readonly H5SessionRow[]): Workspace | null {
  const latest = rows[0];
  if (!latest) return null;
  return {
    cwd,
    lastUsed: latest.modified,
    totalSessions: rows.length,
    runningCount: rows.filter((row) => row.running).length,
    firstMessage: latest.firstMessage,
    ...(latest.name ? { latestSessionName: latest.name } : {}),
  };
}

export function createH5SessionListSource(
  slug: string,
  cwd: string,
  fetcher: typeof fetch = fetch,
): SessionListSource {
  const sessionsUrl = `/api/h5/${encodeURIComponent(slug)}/sessions`;

  const read = async (signal?: AbortSignal): Promise<H5SessionRow[]> => {
    const res = await fetcher(sessionsUrl, signal ? { signal, cache: "no-store" } : { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { sessions?: H5SessionRow[] };
    return Array.isArray(body.sessions) ? body.sessions : [];
  };

  const page = async (query: SessionListQuery, signal?: AbortSignal): Promise<SessionPage> => {
    const rows = await read(signal);
    const sessions = rows
      .filter((row) => row.cwd === (query.cwd ?? cwd))
      .filter((row) => matchesSessionDate(row.modified, query.dateRange ?? null))
      .map(toSessionInfo);
    return { sessions, nextCursor: null };
  };

  return {
    async listSessions(query, signal) {
      return await page(query, signal);
    },
    async listWorkspaces(query, signal): Promise<WorkspacesResponse> {
      const rows = (await read(signal)).filter((row) => row.cwd === (query.cwd ?? cwd));
      const workspace = workspaceOf(query.cwd ?? cwd, rows);
      return {
        workspaces: workspace ? [workspace] : [],
        nextCursor: null,
        todaySessions: today(rows),
      };
    },
  };
}
