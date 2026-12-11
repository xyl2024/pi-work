"use client";

import { useSyncExternalStore } from "react";
import { isContentEqual } from "@/lib/client/shallowEqual";
import type { GitDiffFile, GitFileStatus, GitStatusResponse } from "@/lib/shared/git-diff-types";
import { cwdTopic } from "@/lib/shared/status-stream";
import type { CwdStatus } from "@/lib/shared/status-stream-types";
import { statusStream } from "./status-stream";

export type GitRepoStatusEntry = GitStatusResponse;

export interface GitStatusStoreState {
  entriesByCwd: Map<string, GitRepoStatusEntry>;
  isRepoByCwd: Map<string, boolean>;
  currentCwd: string | null;
}

const EMPTY: GitStatusStoreState = {
  entriesByCwd: new Map(),
  isRepoByCwd: new Map(),
  currentCwd: null,
};

let state: GitStatusStoreState = EMPTY;
const listeners = new Set<() => void>();

const FETCH_TIMEOUT_MS = 10_000;

let fetchAbort: AbortController | null = null;

interface TopicTracker {
  cwd: string;
  unsubscribe: () => void;
}

let tracker: TopicTracker | null = null;

function emit() {
  for (const l of listeners) l();
}

function patch(p: Partial<GitStatusStoreState>) {
  let changed = false;
  for (const k in p) {
    if (!isContentEqual(p[k as keyof GitStatusStoreState], state[k as keyof GitStatusStoreState])) {
      changed = true;
      break;
    }
  }
  if (!changed) return;
  state = { ...state, ...p };
  emit();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getSnapshot(): GitStatusStoreState {
  return state;
}

function getServerSnapshot(): GitStatusStoreState {
  return EMPTY;
}

export function useGitStatusStore(): GitStatusStoreState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export type GitStatusLoader = (
  cwd: string,
  force: boolean,
) => Promise<GitStatusResponse | null>;

const desktopLoader: GitStatusLoader = async (cwd, force) => {
  if (fetchAbort) {
    fetchAbort.abort();
  }
  fetchAbort = new AbortController();
  const signal = fetchAbort.signal;
  const timeoutId = setTimeout(() => fetchAbort?.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(`/api/git?cwd=${encodeURIComponent(cwd)}${force ? "&force=1" : ""}`, { signal });
    if (!res.ok) return null;
    return (await res.json()) as GitStatusResponse;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
    if (fetchAbort?.signal === signal) fetchAbort = null;
  }
};

let loader: GitStatusLoader = desktopLoader;

function pushedSummary(cwd: string): string {
  const git = statusStream.getSnapshot<CwdStatus>(cwdTopic(cwd))?.git;
  if (!git) return "";
  return `${git.branch ?? ""}\u0000${git.changedFiles}\u0000${git.additions}\u0000${git.deletions}`;
}

function trackPushedSummary(cwd: string): void {
  const topic = cwdTopic(cwd);
  let summary: string | null =
    statusStream.getSnapshot<CwdStatus>(topic) === undefined ? null : pushedSummary(cwd);
  const unsubscribe = statusStream.subscribe(topic, () => {
    const next = pushedSummary(cwd);
    if (summary === null) {
      summary = next;
      return;
    }
    if (next === summary) return;
    summary = next;
    if (state.currentCwd !== cwd) return;
    void fetchAndStore(cwd);
  });
  tracker = { cwd, unsubscribe };
}

function untrack(): void {
  if (!tracker) return;
  tracker.unsubscribe();
  tracker = null;
}

export function startTracking(cwd: string, source: GitStatusLoader = desktopLoader): void {
  loader = source;
  if (state.currentCwd === cwd) return;

  if (fetchAbort) {
    fetchAbort.abort();
    fetchAbort = null;
  }

  untrack();
  patch({ currentCwd: cwd });
  trackPushedSummary(cwd);

  void fetchAndStore(cwd);
}

export function stopTracking(): void {
  if (fetchAbort) {
    fetchAbort.abort();
    fetchAbort = null;
  }
  untrack();
  patch({ currentCwd: null });
}

export function refreshGitStatus(cwd: string): void {
  if (state.currentCwd !== cwd) return;
  void fetchAndStore(cwd, true);
}

async function fetchAndStore(cwd: string, force = false): Promise<void> {
  const data = await loader(cwd, force);
  if (data === null) return;
  if (state.currentCwd !== cwd) return;

  const nextEntries = new Map(state.entriesByCwd);
  nextEntries.set(cwd, data);

  const nextIsRepo = new Map(state.isRepoByCwd);
  nextIsRepo.set(cwd, data.repoRoot !== null);

  patch({ entriesByCwd: nextEntries, isRepoByCwd: nextIsRepo });
}

const PRIORITY: Record<GitFileStatus, number> = {
  U: 0,
  M: 1,
  D: 2,
  A: 3,
  R: 4,
  C: 4,
  T: 4,
  "??": 5,
};

function worstStatus(a: GitFileStatus | undefined, b: GitFileStatus): GitFileStatus {
  if (a === undefined) return b;
  return PRIORITY[a] <= PRIORITY[b] ? a : b;
}

export function aggregateFolderStatuses(files: GitDiffFile[]): Map<string, GitFileStatus> {
  const map = new Map<string, GitFileStatus>();
  for (const f of files) {
    let dir = dirnamePosix(f.path);
    while (true) {
      const cur = map.get(dir);
      const next = worstStatus(cur, f.status);
      map.set(dir, next);
      if (dir === "") break;
      dir = parentDirPosix(dir);
    }
  }
  return map;
}

function dirnamePosix(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? "" : p.slice(0, i);
}

function parentDirPosix(p: string): string {
  const i = p.lastIndexOf("/");
  return i <= 0 ? "" : p.slice(0, i);
}
