"use client";

import { useEffect, useState } from "react";
import type { ShellStatusBarData } from "@/components/app-shell/ShellStatusBar";
import { h5StatusStream } from "@/lib/client/h5-status-stream";
import { useStatusTopicOf } from "@/lib/client/status-stream-hooks";
import { cwdTopic } from "@/lib/shared/status-stream";
import type { CwdStatus } from "@/lib/shared/status-stream-types";
import { EMPTY_GIT_SUMMARY, type GitWorkingSummary } from "@/lib/shared/git-summary";
import type { StatusBarSnapshot } from "@/lib/shared/status-bar-format";

export function h5StatusBarData(
  snapshot: StatusBarSnapshot | null,
  git: GitWorkingSummary | undefined,
): ShellStatusBarData {
  return {
    os: snapshot?.os ?? "—",
    shell: snapshot?.shell ?? "—",
    channels: 0,
    git: git ?? EMPTY_GIT_SUMMARY,
    today: { tokens: 0, cost: 0 },
    session: snapshot?.session ?? null,
  };
}

function useH5StatusBarSnapshot(
  slug: string,
  instanceId: string,
  running: boolean,
): StatusBarSnapshot | null {
  const [snapshot, setSnapshot] = useState<StatusBarSnapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const query = `instance=${encodeURIComponent(instanceId)}`;
        const res = await fetch(`/api/h5/${encodeURIComponent(slug)}/status-bar?${query}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = (await res.json()) as StatusBarSnapshot;
        if (!cancelled) setSnapshot(body);
      } catch {
      }
    };
    void refresh();
    return () => {
      cancelled = true;
    };
  }, [slug, instanceId, running]);

  return snapshot;
}

export function useH5StatusBar(
  slug: string,
  instanceId: string,
  cwd: string,
  running: boolean,
): ShellStatusBarData {
  const snapshot = useH5StatusBarSnapshot(slug, instanceId, running);
  const pushed = useStatusTopicOf<CwdStatus>(h5StatusStream(slug), cwdTopic(cwd));
  return h5StatusBarData(snapshot, pushed?.git);
}
