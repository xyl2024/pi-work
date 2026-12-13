"use client";

import { useEffect, useState } from "react";
import { h5StatusStream } from "@/lib/client/h5-status-stream";
import { pickGitSummary } from "@/lib/client/git-status-store";
import { useDerivedStatusValue } from "@/lib/client/status-stream-hooks";
import type { GitStatusResponse } from "@/lib/shared/git-diff-types";
import { cwdTopic } from "@/lib/shared/status-stream";
import type { CwdStatus } from "@/lib/shared/status-stream-types";

export function useH5GitStatus(slug: string, cwd: string, active: boolean): GitStatusResponse | null {
  const summary = useDerivedStatusValue<CwdStatus, string | null>(
    h5StatusStream(slug),
    active ? cwdTopic(cwd) : null,
    pickGitSummary,
  );
  const [status, setStatus] = useState<GitStatusResponse | null>(null);

  useEffect(() => {
    if (!active) {
      setStatus(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/h5/${encodeURIComponent(slug)}/git`, { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as GitStatusResponse;
        if (!cancelled) setStatus(body);
      } catch {}
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [slug, cwd, active, summary]);

  return status;
}
