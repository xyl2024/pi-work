import { describe, expect, it } from "vitest";

import { h5StatusBarData } from "@/hooks/useH5StatusBar";
import { EMPTY_GIT_SUMMARY } from "@/lib/shared/git-summary";

const USAGE = {
  inputTokensWithCache: 1200,
  inputTokens: 1000,
  outputTokens: 300,
  cacheReadTokens: 200,
  cacheWriteTokens: 0,
  totalTokens: 1500,
  costTotal: 0.0123,
  cacheHitRate: 0.5,
  avgTtftMs: 800,
  avgGenerationTps: 40,
  messageCount: 3,
};

const GIT_SUMMARY = { branch: "main", changedFiles: 2, additions: 5, deletions: 1 };

describe("h5 status bar data", () => {
  it("takes the git summary from the shared cwd topic, not from the instance snapshot", () => {
    const data = h5StatusBarData({ os: "Linux", shell: "bash", session: USAGE }, GIT_SUMMARY);

    expect(data).toEqual({
      os: "Linux",
      shell: "bash",
      channels: 0,
      git: GIT_SUMMARY,
      today: { tokens: 0, cost: 0 },
      session: USAGE,
    });
  });

  it("shows an empty git summary until the cwd topic pushes one", () => {
    const data = h5StatusBarData({ os: "Linux", shell: "bash", session: null }, undefined);

    expect(data.git).toEqual(EMPTY_GIT_SUMMARY);
  });

  it("falls back to placeholders before the instance snapshot arrives", () => {
    const data = h5StatusBarData(null, undefined);

    expect(data).toMatchObject({ os: "—", shell: "—", session: null });
  });
});
