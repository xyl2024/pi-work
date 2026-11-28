"use client";

import type { ShellStatusBarData } from "@/components/app-shell/ShellStatusBar";
import { usePolledJson } from "@/hooks/usePolledJson";
import { EMPTY_GIT_SUMMARY, type GitWorkingSummary } from "@/lib/shared/git-summary";
import type { SessionUsageSummary } from "@/lib/shared/token-audit-types";

export interface H5StatusBarPayload {
  os: string;
  shell: string;
  git: GitWorkingSummary;
  session: SessionUsageSummary | null;
}

const EMPTY: H5StatusBarPayload = {
  os: "—",
  shell: "—",
  git: EMPTY_GIT_SUMMARY,
  session: null,
};

const REFRESH_MS = 5000;

export function statusBarDataOf(payload: H5StatusBarPayload): ShellStatusBarData {
  return {
    os: payload.os,
    shell: payload.shell,
    channels: 0,
    git: payload.git,
    today: { tokens: 0, cost: 0 },
    session: payload.session,
  };
}

export function useH5StatusBar(slug: string, instanceId: string): ShellStatusBarData {
  const query = `instance=${encodeURIComponent(instanceId)}`;
  const { value } = usePolledJson<H5StatusBarPayload>(
    `/api/h5/${encodeURIComponent(slug)}/status-bar?${query}`,
    REFRESH_MS,
  );
  return statusBarDataOf(value ?? EMPTY);
}
