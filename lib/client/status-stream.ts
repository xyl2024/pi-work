"use client";

import { decodeStatusFrame, statusTopicsQuery, type StatusFrame, type StatusTopic } from "@/lib/shared/status-stream";

export type StatusStreamConnectionState = "connecting" | "live" | "unavailable";

export interface StatusStreamHandlers {
  onFrame(frame: StatusFrame): void;
  onConnection(state: StatusStreamConnectionState): void;
}

export interface StatusStreamTransport {
  open(topics: readonly StatusTopic[], handlers: StatusStreamHandlers): () => void;
}

export type StatusStreamEndpoint = (topics: readonly StatusTopic[]) => string;

export interface StatusStreamStore {
  subscribe(topic: StatusTopic, listener: () => void): () => void;
  subscribeConnection(listener: () => void): () => void;
  getSnapshot<T>(topic: StatusTopic): T | undefined;
  getRevision(topic: StatusTopic): number | null;
  getConnection(): StatusStreamConnectionState;
}

const BACKOFF_BASE_MS = 1_000;
const BACKOFF_MAX_MS = 15_000;
const UNAVAILABLE_AFTER_MS = 30_000;

function topicOfFrame(frame: StatusFrame): StatusTopic {
  switch (frame.type) {
    case "global":
      return "global";
    case "session":
      return "session";
    case "cwd":
      return frame.topic;
    default: {
      const exhaustive: never = frame;
      return exhaustive;
    }
  }
}

export function createStatusStreamStore(transport: StatusStreamTransport): StatusStreamStore {
  const topicListeners = new Map<StatusTopic, Set<() => void>>();
  const connectionListeners = new Set<() => void>();
  const snapshots = new Map<StatusTopic, unknown>();
  const revisions = new Map<StatusTopic, number>();

  let close: (() => void) | null = null;
  let state: StatusStreamConnectionState = "connecting";
  let attempt = 0;
  let failingSince: number | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let watchingVisibility = false;

  function emitConnection(): void {
    for (const listener of [...connectionListeners]) listener();
  }

  function setState(next: StatusStreamConnectionState): void {
    if (state === next) return;
    state = next;
    emitConnection();
  }

  function isHidden(): boolean {
    return typeof document !== "undefined" && document.hidden === true;
  }

  function clearRetry(): void {
    if (retryTimer === null) return;
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  function closeConnection(): void {
    clearRetry();
    const current = close;
    close = null;
    if (current) current();
  }

  function openConnection(): void {
    closeConnection();
    if (topicListeners.size === 0) {
      setState("connecting");
      return;
    }
    revisions.clear();
    close = transport.open([...topicListeners.keys()], {
      onFrame: handleFrame,
      onConnection: handleConnection,
    });
  }

  function scheduleRetry(): void {
    closeConnection();
    failingSince ??= Date.now();
    attempt += 1;
    if (Date.now() - failingSince >= UNAVAILABLE_AFTER_MS) setState("unavailable");
    retryTimer = setTimeout(
      () => {
        retryTimer = null;
        openConnection();
      },
      Math.min(BACKOFF_BASE_MS * 2 ** (attempt - 1), BACKOFF_MAX_MS),
    );
  }

  function handleConnection(next: StatusStreamConnectionState): void {
    if (next === "live") {
      attempt = 0;
      failingSince = null;
      setState("live");
      return;
    }
    scheduleRetry();
  }

  function handleFrame(frame: StatusFrame): void {
    const topic = topicOfFrame(frame);
    const current = revisions.get(topic);
    if (current !== undefined && frame.revision <= current) return;
    revisions.set(topic, frame.revision);
    snapshots.set(topic, frame.status);
    const listeners = topicListeners.get(topic);
    if (!listeners) return;
    for (const listener of [...listeners]) listener();
  }

  function handleVisibility(): void {
    if (isHidden()) {
      closeConnection();
      return;
    }
    openConnection();
  }

  function watchVisibility(): void {
    if (watchingVisibility || typeof document === "undefined") return;
    watchingVisibility = true;
    document.addEventListener("visibilitychange", handleVisibility);
  }

  function unwatchVisibility(): void {
    if (!watchingVisibility || typeof document === "undefined") return;
    watchingVisibility = false;
    document.removeEventListener("visibilitychange", handleVisibility);
  }

  function syncConnection(): void {
    if (topicListeners.size === 0) {
      closeConnection();
      setState("connecting");
      unwatchVisibility();
      return;
    }
    watchVisibility();
    if (isHidden()) {
      closeConnection();
      return;
    }
    openConnection();
  }

  function subscribe(topic: StatusTopic, listener: () => void): () => void {
    const existing = topicListeners.get(topic);
    const listeners = existing ?? new Set<() => void>();
    if (!existing) topicListeners.set(topic, listeners);
    listeners.add(listener);
    if (!existing) syncConnection();
    return () => {
      listeners.delete(listener);
      if (listeners.size > 0) return;
      topicListeners.delete(topic);
      syncConnection();
    };
  }

  function subscribeConnection(listener: () => void): () => void {
    connectionListeners.add(listener);
    return () => {
      connectionListeners.delete(listener);
    };
  }

  function getSnapshot<T>(topic: StatusTopic): T | undefined {
    return snapshots.get(topic) as T | undefined;
  }

  function getRevision(topic: StatusTopic): number | null {
    return revisions.get(topic) ?? null;
  }

  function getConnection(): StatusStreamConnectionState {
    return state;
  }

  return { subscribe, subscribeConnection, getSnapshot, getRevision, getConnection };
}

function parseFrameData(data: string): StatusFrame | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  return decodeStatusFrame(parsed);
}

function statusEventsEndpoint(topics: readonly StatusTopic[]): string {
  return `/api/status/events?${statusTopicsQuery(topics)}`;
}

export function eventSourceTransport(endpoint: StatusStreamEndpoint = statusEventsEndpoint): StatusStreamTransport {
  return {
    open(topics, handlers) {
      if (typeof EventSource === "undefined") return () => {};
      const source = new EventSource(endpoint(topics));
      source.onopen = () => handlers.onConnection("live");
      source.onmessage = (event: MessageEvent<string>) => {
        const frame = parseFrameData(event.data);
        if (frame !== null) handlers.onFrame(frame);
      };
      source.onerror = () => handlers.onConnection("connecting");
      return () => {
        source.onopen = null;
        source.onmessage = null;
        source.onerror = null;
        source.close();
      };
    },
  };
}

export const statusStream: StatusStreamStore = createStatusStreamStore(eventSourceTransport());
