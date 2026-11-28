import type { SessionInfo, WorkspacesResponse } from "@/lib/shared/types";
import { appendSessionDateRange, type SessionDateRange } from "@/lib/shared/session-date-filter";
import type { SessionSourceKind } from "@/lib/shared/session-source-marker";

export interface SessionListScope {
  cwd: string;
  sources?: readonly SessionSourceKind[];
}

export interface SessionListQuery {
  cwd?: string;
  dateRange?: SessionDateRange | null;
  sources?: readonly SessionSourceKind[] | null;
  limit: number;
  cursor?: string | null;
}

export interface SessionPage {
  sessions: SessionInfo[];
  nextCursor: string | null;
}

export interface SessionListSource {
  listWorkspaces(query: SessionListQuery, signal?: AbortSignal): Promise<WorkspacesResponse>;
  listSessions(query: SessionListQuery, signal?: AbortSignal): Promise<SessionPage>;
}

export function sessionListParams(query: SessionListQuery): URLSearchParams {
  const params = new URLSearchParams();
  params.set("limit", String(query.limit));
  if (query.cwd) params.set("cwd", query.cwd);
  if (query.sources?.length) params.set("sources", query.sources.join(","));
  appendSessionDateRange(params, query.dateRange ?? null);
  if (query.cursor) params.set("cursor", query.cursor);
  return params;
}

export function workspaceListParams(query: SessionListQuery): URLSearchParams {
  const params = new URLSearchParams();
  params.set("limit", String(query.limit));
  if (query.cwd) params.set("cwd", query.cwd);
  if (query.sources?.length) params.set("sources", query.sources.join(","));
  appendSessionDateRange(params, query.dateRange ?? null, "today");
  if (query.cursor) params.set("cursor", query.cursor);
  return params;
}

async function getJson<T>(fetcher: typeof fetch, url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetcher(url, signal ? { signal } : undefined);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function createHttpSessionListSource(fetcher: typeof fetch = fetch): SessionListSource {
  return {
    listWorkspaces(query, signal) {
      return getJson<WorkspacesResponse>(
        fetcher,
        `/api/workspaces?${workspaceListParams(query).toString()}`,
        signal,
      );
    },
    listSessions(query, signal) {
      return getJson<SessionPage>(
        fetcher,
        `/api/sessions?${sessionListParams(query).toString()}`,
        signal,
      );
    },
  };
}

export const desktopSessionListSource: SessionListSource = createHttpSessionListSource();
