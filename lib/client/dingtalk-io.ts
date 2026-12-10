"use client";

import { errorMessage } from "@/lib/shared/error-message";
import type {
  DingTalkAuthSnapshot,
  DingTalkProfileOverview,
} from "@/lib/shared/dingtalk-auth";
import type { DingTalkLoginFrame } from "@/lib/shared/dingtalk-login";

export interface DingTalkActionFailure {
  code: string;
  detail: string | null;
}

export class DingTalkActionError extends Error {
  constructor(
    readonly code: string,
    readonly detail: string | null,
  ) {
    super(code);
    this.name = "DingTalkActionError";
  }
}

export function dingTalkActionFailure(error: unknown): DingTalkActionFailure {
  if (error instanceof DingTalkActionError) return { code: error.code, detail: error.detail };
  return { code: errorMessage(error), detail: null };
}

export async function fetchDingTalkStatus(signal?: AbortSignal): Promise<DingTalkAuthSnapshot> {
  const res = await fetch("/api/dingtalk/status", { cache: "no-store", signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as DingTalkAuthSnapshot;
}

export async function fetchDingTalkProfiles(
  signal?: AbortSignal,
): Promise<DingTalkProfileOverview> {
  const res = await fetch("/api/dingtalk/profiles", { cache: "no-store", signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as DingTalkProfileOverview;
}

export async function startDingTalkLogin(signal?: AbortSignal): Promise<DingTalkLoginFrame> {
  const res = await fetch("/api/dingtalk/login", {
    method: "POST",
    cache: "no-store",
    signal,
  });
  if (!res.ok) throw await actionError(res);
  return (await res.json()) as DingTalkLoginFrame;
}

export async function fetchDingTalkLoginFrame(
  sessionId: number,
  cursor: number,
  signal?: AbortSignal,
): Promise<DingTalkLoginFrame | null> {
  const query = new URLSearchParams({ sessionId: String(sessionId), cursor: String(cursor) });
  const res = await fetch(`/api/dingtalk/login?${query.toString()}`, {
    cache: "no-store",
    signal,
  });
  if (res.status === 410) return null;
  if (!res.ok) throw await actionError(res);
  return (await res.json()) as DingTalkLoginFrame;
}

export async function startDingTalkLogout(signal?: AbortSignal): Promise<void> {
  await postDingTalkAction("/api/dingtalk/logout", null, signal);
}

export async function startDingTalkProfileSwitch(
  id: string,
  signal?: AbortSignal,
): Promise<void> {
  await postDingTalkAction("/api/dingtalk/profile/switch", { id }, signal);
}

async function postDingTalkAction(
  path: string,
  body: Record<string, unknown> | null,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(path, {
    method: "POST",
    cache: "no-store",
    signal,
    ...(body === null
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!res.ok) throw await actionError(res);
}

async function actionError(res: Response): Promise<DingTalkActionError> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
  return new DingTalkActionError(body.error ?? `HTTP ${res.status}`, body.detail ?? null);
}
