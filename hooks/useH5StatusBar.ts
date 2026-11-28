"use client";

import { useEffect, useState } from "react";
import type { ShellStatusBarData } from "@/components/app-shell/ShellStatusBar";
import type { SessionUsageSummary } from "@/lib/shared/token-audit-types";

export interface H5GitSummary {
  branch: string | null;
  changedFiles: number;
  additions: number;
  deletions: number;
}

export interface H5StatusBarPayload {
  os: string;
  shell: string;
  git: H5GitSummary;
  session: SessionUsageSummary | null;
}

const EMPTY: H5StatusBarPayload = {
  os: "—",
  shell: "—",
  git: { branch: null, changedFiles: 0, additions: 0, deletions: 0 },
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
  const [payload, setPayload] = useState<H5StatusBarPayload>(EMPTY);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const query = `instance=${encodeURIComponent(instanceId)}`;
        const res = await fetch(`/api/h5/${encodeURIComponent(slug)}/status-bar?${query}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = (await res.json()) as H5StatusBarPayload;
        if (!cancelled) setPayload(body);
      } catch {
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [slug, instanceId]);

  return statusBarDataOf(payload);
}
