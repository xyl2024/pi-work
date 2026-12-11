import { NextResponse } from "next/server";
import { matchesSessionDate, parseSessionDateRange } from "@/lib/shared/session-date-filter";
import { isUserVisibleSession } from "@/lib/shared/session-visibility";
import { matchesSessionSources, parseSessionSourceList } from "@/lib/shared/session-source-marker";
import { listAllSessionsHeaderOnly } from "@/lib/server/session-reader";
import { listRunningRpcSessions } from "@/lib/server/session-registry";
import { resolveSessionSandboxPolicies, sessionSandboxFields } from "@/lib/server/session-permission-visibility";
import { listSubagentChildSessionIds } from "@/lib/server/subagent-store";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import type { WorkspacesResponse, Workspace } from "@/lib/shared/types";

export const dynamic = "force-dynamic";

const log = createLogger("api/workspaces");

interface Cursor {
  lastUsed: string;
  cwd: string;
}

function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

function decodeCursor(raw: string): Cursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<Cursor>;
    if (typeof parsed.lastUsed === "string" && typeof parsed.cwd === "string") {
      return { lastUsed: parsed.lastUsed, cwd: parsed.cwd };
    }
  } catch {}
  return null;
}

export async function GET(request: Request) {
  const startedAt = Date.now();
  const url = new URL(request.url);
  const dateRange = parseSessionDateRange(url.searchParams);
  const todayRange = parseSessionDateRange(url.searchParams, "today");
  if (dateRange === undefined || todayRange === undefined) {
    return NextResponse.json({ error: "Invalid session date range" }, { status: 400 });
  }
  const limitRaw = url.searchParams.get("limit");
  const cwd = url.searchParams.get("cwd") || undefined;
  const sources = parseSessionSourceList(url.searchParams.get("sources"));
  if (sources === undefined) {
    return NextResponse.json({ error: "Invalid session sources" }, { status: 400 });
  }
  const cursorRaw = url.searchParams.get("cursor");
  const limit = limitRaw === "all" ? Number.POSITIVE_INFINITY : limitRaw ? Math.max(1, parseInt(limitRaw, 10) || 0) : 5;
  const cursor = cursorRaw ? decodeCursor(cursorRaw) : null;

  log.debug("list workspaces requested", { limit, cwd, sources: sources ?? undefined, hasCursor: !!cursor });
  try {
    const allSessions = await listAllSessionsHeaderOnly();
    const subagentIds = new Set(listSubagentChildSessionIds());
    const all = allSessions.filter(
      (session) =>
        !!session.cwd &&
        (!cwd || session.cwd === cwd) &&
        matchesSessionSources(session.source, sources) &&
        isUserVisibleSession(session, subagentIds) &&
        matchesSessionDate(session.modified, dateRange),
    );

    const byCwd = new Map<string, { lastUsed: string; firstSession: (typeof all)[number] }>();
    for (const s of all) {
      if (!s.cwd) continue;
      const existing = byCwd.get(s.cwd);
      if (!existing || s.modified > existing.lastUsed) {
        byCwd.set(s.cwd, { lastUsed: s.modified, firstSession: s });
      }
    }

    const cwdBySessionId = new Map<string, string>();
    for (const s of all) if (s.cwd) cwdBySessionId.set(s.id, s.cwd);
    const runningByCwd = new Map<string, number>();
    const runningIds = new Set<string>();
    const sandboxStates = resolveSessionSandboxPolicies(all.map((session) => session.id));
    for (const { id, running } of listRunningRpcSessions()) {
      if (!running) continue;
      runningIds.add(id);
      const cwd = cwdBySessionId.get(id);
      if (!cwd) continue;
      runningByCwd.set(cwd, (runningByCwd.get(cwd) ?? 0) + 1);
    }

    const countByCwd = new Map<string, number>();
    for (const s of all) {
      if (!s.cwd) continue;
      countByCwd.set(s.cwd, (countByCwd.get(s.cwd) ?? 0) + 1);
    }

    const rows: Workspace[] = [];
    for (const [cwd, info] of byCwd) {
      rows.push({
        cwd,
        lastUsed: info.lastUsed,
        totalSessions: countByCwd.get(cwd) ?? 0,
        runningCount: runningByCwd.get(cwd) ?? 0,
        firstMessage: info.firstSession.firstMessage,
        latestSessionName: info.firstSession.name,
      });
    }

    rows.sort((a, b) => {
      const t = b.lastUsed.localeCompare(a.lastUsed);
      return t !== 0 ? t : a.cwd.localeCompare(b.cwd);
    });

    let startIdx = 0;
    if (cursor) {
      const idx = rows.findIndex((r) => r.lastUsed === cursor.lastUsed && r.cwd === cursor.cwd);
      if (idx >= 0) startIdx = idx + 1;
    }

    const page = rows.slice(startIdx, limit === Number.POSITIVE_INFINITY ? undefined : startIdx + limit);
    const hasMore = startIdx + limit < rows.length;
    const nextCursor =
      hasMore && page.length > 0
        ? encodeCursor({ lastUsed: page[page.length - 1].lastUsed, cwd: page[page.length - 1].cwd })
        : null;

    const response: WorkspacesResponse = {
      workspaces: page,
      nextCursor,
      totalSessions: all.length,
      ...(todayRange
        ? {
            todaySessions: all
              .filter((session) => matchesSessionDate(session.modified, todayRange))
              .map((session) => ({
                ...session,
                running: runningIds.has(session.id),
                ...sessionSandboxFields(sandboxStates[session.id]),
              })),
          }
        : {}),
    };

    log.info("list workspaces completed", {
      returned: page.length,
      total: rows.length,
      hasNextCursor: nextCursor !== null,
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json(response);
  } catch (error) {
    log.error("list workspaces failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
