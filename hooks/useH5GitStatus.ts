"use client";

import { useEffect, useState } from "react";
import type { GitStatusResponse } from "@/lib/shared/git-diff-types";

const REFRESH_MS = 5000;

export function useH5GitStatus(slug: string, active: boolean): GitStatusResponse | null {
  const [status, setStatus] = useState<GitStatusResponse | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const res = await fetch(`/api/h5/${encodeURIComponent(slug)}/git`, { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as GitStatusResponse;
        if (!cancelled) setStatus(body);
      } catch {
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [slug, active]);

  return status;
}
