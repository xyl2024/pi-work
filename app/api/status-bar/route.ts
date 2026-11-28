import { NextResponse } from "next/server";
import { readGitSummary, machineOsName } from "@/lib/server/status-bar";
import { currentInteractiveShellName } from "@/lib/server/interactive-shell";
import { summarize, summarizeSessions } from "@/lib/server/token-audit-store";
import { listChannels } from "@/lib/server/channels";
import { listDescendantSubagentSessionIds } from "@/lib/server/subagent-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const cwd = params.get("cwd");
  const sessionId = params.get("sessionId")?.trim() || null;

  const tokenTotals = summarize("today", "none").totals;
  const activeChannels = listChannels().filter((c) => c.status === "connected").length;

  let session: ReturnType<typeof summarizeSessions> | null = null;
  if (sessionId) {
    let subagentSessionIds: string[] = [];
    try {
      subagentSessionIds = listDescendantSubagentSessionIds(sessionId);
    } catch {
    }
    session = summarizeSessions([sessionId, ...subagentSessionIds]);
  }

  return NextResponse.json({
    os: machineOsName(),
    shell: currentInteractiveShellName(),
    channels: activeChannels,
    git: await readGitSummary(cwd),
    today: {
      tokens: tokenTotals.inputTokens + tokenTotals.outputTokens + tokenTotals.cacheReadTokens + tokenTotals.cacheWriteTokens,
      cost: tokenTotals.costTotal,
    },
    session,
  });
}
