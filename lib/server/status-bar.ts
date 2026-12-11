import { readFileSync } from "node:fs";
import { getRepoStatus } from "./git-diff";
import { summarizeSessions } from "./token-audit-store";
import { listDescendantSubagentSessionIds } from "./subagent-store";
import { EMPTY_GIT_SUMMARY, type GitWorkingSummary } from "@/lib/shared/git-summary";
import type { SessionUsageSummary } from "@/lib/shared/token-audit-types";

function linuxDistributionName(): string | null {
  try {
    const content = readFileSync("/etc/os-release", "utf8");
    const match = content.match(/^NAME=(.*)$/m) ?? content.match(/^PRETTY_NAME=(.*)$/m);
    if (!match) return null;
    const value = match[1]
      .trim()
      .replace(/^("|')(.*)\1$/, "$2")
      .trim();
    return value || null;
  } catch {
    return null;
  }
}

export function machineOsName(): string {
  switch (process.platform) {
    case "win32":
      return "Windows";
    case "darwin":
      return "macOS";
    case "linux":
      return linuxDistributionName() ?? "Linux";
    default:
      return process.platform;
  }
}

export async function readGitSummary(
  cwd: string | null | undefined,
  options: { force?: boolean } = {},
): Promise<GitWorkingSummary> {
  if (!cwd) return EMPTY_GIT_SUMMARY;
  try {
    const status = options.force ? await getRepoStatus(cwd, { force: true }) : await getRepoStatus(cwd);
    return {
      branch: status.branch,
      changedFiles: status.files.length,
      additions: status.files.reduce((sum, file) => sum + file.additions, 0),
      deletions: status.files.reduce((sum, file) => sum + file.deletions, 0),
    };
  } catch {
    return EMPTY_GIT_SUMMARY;
  }
}

export function sessionUsageSummary(sessionId: string | null): SessionUsageSummary | null {
  if (!sessionId) return null;
  let subagentSessionIds: string[] = [];
  try {
    subagentSessionIds = listDescendantSubagentSessionIds(sessionId);
  } catch {}
  return summarizeSessions([sessionId, ...subagentSessionIds]);
}
