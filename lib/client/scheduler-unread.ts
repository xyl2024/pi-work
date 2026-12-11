"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  NO_SCHEDULER_UNREAD,
  schedulerUnreadSince,
  type SchedulerUnreadCounts,
} from "@/lib/shared/scheduler-unread";
import { useGlobalStatus } from "./status-stream-hooks";

const SEEN_AT_KEY = "pi-work/scheduler-unread-seen-at";

const listeners = new Set<() => void>();
let seenAt: number | null = null;

function emit(): void {
  for (const listener of [...listeners]) listener();
}

function writeSeenAt(value: number): void {
  seenAt = value;
  try {
    window.localStorage.setItem(SEEN_AT_KEY, String(value));
  } catch {
  }
}

function readSeenAt(): number {
  if (seenAt !== null) return seenAt;
  if (typeof window === "undefined") return 0;
  let stored: number | null = null;
  try {
    const raw = window.localStorage.getItem(SEEN_AT_KEY);
    const parsed = raw === null ? NaN : Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) stored = parsed;
  } catch {
  }
  const resolved = stored ?? Date.now();
  writeSeenAt(resolved);
  return resolved;
}

function subscribeSeenAt(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSeenAt(): number {
  return readSeenAt();
}

export function markSchedulerSeen(): void {
  writeSeenAt(Date.now());
  emit();
}

export function useSchedulerUnread(): SchedulerUnreadCounts {
  const global = useGlobalStatus();
  const seen = useSyncExternalStore(subscribeSeenAt, getSeenAt, getSeenAt);
  const finished = global?.scheduler.finished;
  return useMemo(
    () => (finished === undefined ? NO_SCHEDULER_UNREAD : schedulerUnreadSince(finished, seen)),
    [finished, seen],
  );
}
