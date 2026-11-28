import type { SessionInfo, Workspace, WorkspacesResponse } from "@/lib/shared/types";
import { sessionInfoOf } from "@/lib/shared/session-info";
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

export interface H5SessionListPage {
  sessions: H5SessionRow[];
  nextCursor: string | null;
}

function toSessionInfo(row: H5SessionRow): SessionInfo {
  return sessionInfoOf(row.id, row.cwd, {
    name: row.name ?? "",
    created: row.created,
    modified: row.modified,
    messageCount: row.messageCount,
    firstMessage: row.firstMessage,
    running: row.running,
  });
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

function sourceParams(sources: readonly SessionSourceKind[] | null | undefined): URLSearchParams {
  const params = new URLSearchParams();
  if (sources?.length) params.set("sources", sources.join(","));
  return params;
}

export function createH5SessionListSource(
  slug: string,
  cwd: string,
  fetcher: typeof fetch = fetch,
): SessionListSource {
  const sessionsUrl = `/api/h5/${encodeURIComponent(slug)}/sessions`;

  const read = async (params: URLSearchParams, signal?: AbortSignal): Promise<H5SessionListPage> => {
    const query = params.toString();
    const res = await fetcher(query ? `${sessionsUrl}?${query}` : sessionsUrl, {
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { sessions?: H5SessionRow[]; nextCursor?: string | null };
    return {
      sessions: Array.isArray(body.sessions) ? body.sessions : [],
      nextCursor: typeof body.nextCursor === "string" ? body.nextCursor : null,
    };
  };

  return {
    async listSessions(query, signal) {
      const params = sourceParams(query.sources);
      params.set("limit", String(query.limit));
      if (query.cursor) params.set("cursor", query.cursor);
      const page = await read(params, signal);
      const sessions = page.sessions
        .filter((row) => row.cwd === (query.cwd ?? cwd))
        .filter((row) => matchesSessionDate(row.modified, query.dateRange ?? null))
        .map(toSessionInfo);
      return { sessions, nextCursor: page.nextCursor } satisfies SessionPage;
    },
    async listWorkspaces(query, signal): Promise<WorkspacesResponse> {
      const rows = (await read(sourceParams(query.sources), signal)).sessions.filter(
        (row) => row.cwd === (query.cwd ?? cwd),
      );
      const workspace = workspaceOf(query.cwd ?? cwd, rows);
      return {
        workspaces: workspace ? [workspace] : [],
        nextCursor: null,
        todaySessions: today(rows),
      };
    },
  };
}
