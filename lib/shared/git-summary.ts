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
