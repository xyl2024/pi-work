"use client";

import type { DingTalkAuthSnapshot } from "@/lib/shared/dingtalk-auth";

export async function fetchDingTalkStatus(signal?: AbortSignal): Promise<DingTalkAuthSnapshot> {
  const res = await fetch("/api/dingtalk/status", { cache: "no-store", signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as DingTalkAuthSnapshot;
}

export async function startDingTalkLogin(signal?: AbortSignal): Promise<void> {
  await postDingTalkAction("/api/dingtalk/login", signal);
}

export async function startDingTalkLogout(signal?: AbortSignal): Promise<void> {
  await postDingTalkAction("/api/dingtalk/logout", signal);
}

async function postDingTalkAction(path: string, signal?: AbortSignal): Promise<void> {
  const res = await fetch(path, { method: "POST", cache: "no-store", signal });
  if (!res.ok) throw new Error(await errorCode(res));
}

async function errorCode(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error ?? `HTTP ${res.status}`;
}
