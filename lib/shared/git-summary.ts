export interface GitWorkingSummary {
  branch: string | null;
  changedFiles: number;
  additions: number;
  deletions: number;
}

export const EMPTY_GIT_SUMMARY: GitWorkingSummary = {
  branch: null,
  changedFiles: 0,
  additions: 0,
  deletions: 0,
};

export function gitSummaryKey(git: GitWorkingSummary | undefined): string {
  if (!git) return "";
  return [git.branch ?? "", git.changedFiles, git.additions, git.deletions].join("\u0000");
}
