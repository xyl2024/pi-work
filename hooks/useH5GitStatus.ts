"use client";

import { usePolledJson } from "@/hooks/usePolledJson";
import type { GitStatusResponse } from "@/lib/shared/git-diff-types";

const REFRESH_MS = 5000;

export function useH5GitStatus(slug: string, active: boolean): GitStatusResponse | null {
  const url = active ? `/api/h5/${encodeURIComponent(slug)}/git` : null;
  const { value } = usePolledJson<GitStatusResponse>(url, REFRESH_MS);
  return value;
}
