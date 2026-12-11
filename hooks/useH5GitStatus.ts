"use client";

import { useEffect, useRef, useState } from "react";
import { h5StatusStream } from "@/lib/client/h5-status-stream";
import { useStatusTopicOf } from "@/lib/client/status-stream-hooks";
import type { GitStatusResponse } from "@/lib/shared/git-diff-types";
import { cwdTopic } from "@/lib/shared/status-stream";
import type { CwdStatus } from "@/lib/shared/status-stream-types";

function summaryKey(git: CwdStatus["git"] | undefined): string {
  if (!git) return "";
  return [git.branch ?? "", git.changedFiles, git.additions, git.deletions].join("\u0000");
}

export function useH5GitStatus(slug: string, cwd: string, active: boolean): GitStatusResponse | null {
  const pushed = useStatusTopicOf<CwdStatus>(
    h5StatusStream(slug),
    active ? cwdTopic(cwd) : null,
  );
  const summary = summaryKey(pushed?.git);
  const [status, setStatus] = useState<GitStatusResponse | null>(null);
  const loaded = useRef<{ cwd: string; summary: string } | null>(null);

  useEffect(() => {
    if (!active) {
      loaded.current = null;
      setStatus(null);
      return;
    }
    const previous = loaded.current;
    if (previous !== null && previous.cwd === cwd && previous.summary === summary) return;
    loaded.current = { cwd, summary };
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/h5/${encodeURIComponent(slug)}/git`, { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as GitStatusResponse;
        if (!cancelled) setStatus(body);
      } catch {
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [slug, cwd, active, summary]);

  return status;
}
