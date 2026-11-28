import { NextResponse } from "next/server";
import { readGitSummary, machineOsName } from "@/lib/server/status-bar";
import { currentInteractiveShellName } from "@/lib/server/interactive-shell";
import { summarizeSessions } from "@/lib/server/token-audit-store";
import { listDescendantSubagentSessionIds } from "@/lib/server/subagent-store";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { readH5SessionMapping } from "@/lib/server/open-management/h5-sessions";
import type { SessionUsageSummary } from "@/lib/shared/token-audit-types";
import type { GitWorkingSummary } from "@/lib/shared/git-summary";

export interface H5StatusBarPayload {
  os: string;
  shell: string;
  git: GitWorkingSummary;
  session: SessionUsageSummary | null;
}

function sessionUsage(sessionId: string | null): SessionUsageSummary | null {
  if (!sessionId) return null;
  let subagentSessionIds: string[] = [];
  try {
    subagentSessionIds = listDescendantSubagentSessionIds(sessionId);
  } catch {
  }
  return summarizeSessions([sessionId, ...subagentSessionIds]);
}

export async function handleH5StatusBar(req: Request, slug: string): Promise<Response> {
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const instanceId = new URL(req.url).searchParams.get("instance");
  const mapping = instanceId ? readH5SessionMapping(slug, instanceId) : null;
  const payload: H5StatusBarPayload = {
    os: machineOsName(),
    shell: currentInteractiveShellName(),
    git: await readGitSummary(resolved.cwd),
    session: sessionUsage(mapping?.sessionId ?? null),
  };
  return NextResponse.json(payload);
}
