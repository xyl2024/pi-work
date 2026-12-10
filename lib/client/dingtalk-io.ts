"use client";

import type { DingTalkAuthStatus } from "@/lib/shared/dingtalk-auth";

export async function fetchDingTalkStatus(signal?: AbortSignal): Promise<DingTalkAuthStatus> {
  const res = await fetch("/api/dingtalk/status", { cache: "no-store", signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as DingTalkAuthStatus;
}
