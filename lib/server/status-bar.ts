import { readFileSync } from "node:fs";
import { getRepoStatus } from "./git-diff";
import { currentInteractiveShellName } from "@/lib/server/interactive-shell";

export interface GitSummary {
  branch: string | null;
  changedFiles: number;
  additions: number;
  deletions: number;
}

export const EMPTY_GIT_SUMMARY: GitSummary = {
  branch: null,
  changedFiles: 0,
  additions: 0,
  deletions: 0,
};

function linuxDistributionName(): string | null {
  try {
    const content = readFileSync("/etc/os-release", "utf8");
    const match = content.match(/^NAME=(.*)$/m) ?? content.match(/^PRETTY_NAME=(.*)$/m);
    if (!match) return null;
    const value = match[1].trim().replace(/^("|')(.*)\1$/, "$2").trim();
    return value || null;
  } catch {
    return null;
  }
}

export function machineOsName(): string {
  switch (process.platform) {
    case "win32": return "Windows";
    case "darwin": return "macOS";
    case "linux": return linuxDistributionName() ?? "Linux";
    default: return process.platform;
  }
}

export function machineShellName(): string {
  return currentInteractiveShellName();
}

export async function readGitSummary(cwd: string | null | undefined): Promise<GitSummary> {
  if (!cwd) return EMPTY_GIT_SUMMARY;
  try {
    const status = await getRepoStatus(cwd);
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
