import { statusFrame, type StatusFrame, type StatusTopic } from "@/lib/shared/status-stream";
import { createLogger } from "@/lib/server/logger";
import { createStatusSources } from "./sources";

const log = createLogger("status-stream");

export interface StatusSource<TStatus = unknown> {
  snapshot(): TStatus | Promise<TStatus>;
  subscribe(onChange: () => void): () => void;
  dispose(): void;
}

export interface StatusSourceFactory {
  (topic: StatusTopic): StatusSource;
}

export interface StatusBroadcaster {
  subscribe(
    topics: readonly StatusTopic[],
    listener: (frame: StatusFrame) => void,
  ): () => void;
}

interface TopicEntry {
  source: StatusSource;
  listeners: Set<(frame: StatusFrame) => void>;
  unsubscribe: () => void;
  refreshing: boolean;
  scheduled: boolean;
  dirty: boolean;
  lastStatus: { value: unknown } | null;
}

declare global {
  var __piStatusBroadcaster: StatusBroadcaster | undefined;
}

export function createStatusBroadcaster(factory: StatusSourceFactory): StatusBroadcaster {
  const entries = new Map<StatusTopic, TopicEntry>();
  const revisions = new Map<StatusTopic, number>();

  function nextRevision(topic: StatusTopic): number {
    const next = (revisions.get(topic) ?? 0) + 1;
    revisions.set(topic, next);
    return next;
  }

  function deliver(topic: StatusTopic, entry: TopicEntry, status: unknown): void {
    entry.lastStatus = { value: status };
    const frame = statusFrame(topic, nextRevision(topic), status);
    for (const listener of [...entry.listeners]) listener(frame);
  }

  function deliverCurrent(topic: StatusTopic, entry: TopicEntry, listener: (frame: StatusFrame) => void): void {
    if (entry.lastStatus === null) return;
    listener(statusFrame(topic, nextRevision(topic), entry.lastStatus.value));
  }

  async function refresh(topic: StatusTopic, entry: TopicEntry): Promise<void> {
    if (entry.refreshing) return;
    entry.refreshing = true;
    try {
      while (entry.dirty) {
        entry.dirty = false;
        let status: unknown;
        try {
          status = await entry.source.snapshot();
        } catch (error) {
          log.warn("status snapshot failed", { topic, error: String(error) });
          return;
        }
        if (entries.get(topic) !== entry) return;
        deliver(topic, entry, status);
      }
    } finally {
      entry.refreshing = false;
    }
  }

  function requestRefresh(topic: StatusTopic, entry: TopicEntry): void {
    entry.dirty = true;
    if (entry.refreshing || entry.scheduled) return;
    entry.scheduled = true;
    queueMicrotask(() => {
      entry.scheduled = false;
      void refresh(topic, entry);
    });
  }

  function attach(topic: StatusTopic): TopicEntry {
    const source = factory(topic);
    const entry: TopicEntry = {
      source,
      listeners: new Set(),
      unsubscribe: () => {},
      refreshing: false,
      scheduled: false,
      dirty: false,
      lastStatus: null,
    };
    entry.unsubscribe = source.subscribe(() => {
      if (entries.get(topic) !== entry) return;
      requestRefresh(topic, entry);
    });
    entries.set(topic, entry);
    requestRefresh(topic, entry);
    return entry;
  }

  function detach(topic: StatusTopic, entry: TopicEntry): void {
    if (entries.get(topic) !== entry) return;
    entries.delete(topic);
    entry.unsubscribe();
    entry.source.dispose();
  }

  return {
    subscribe(topics, listener) {
      const attached: Array<[StatusTopic, TopicEntry]> = [];
      for (const topic of new Set(topics)) {
        const existing = entries.get(topic);
        const entry = existing ?? attach(topic);
        entry.listeners.add(listener);
        if (existing) deliverCurrent(topic, entry, listener);
        attached.push([topic, entry]);
      }
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        for (const [topic, entry] of attached) {
          entry.listeners.delete(listener);
          if (entry.listeners.size === 0) detach(topic, entry);
        }
      };
    },
  };
}

export function statusBroadcaster(): StatusBroadcaster {
  if (!globalThis.__piStatusBroadcaster) {
    globalThis.__piStatusBroadcaster = createStatusBroadcaster(createStatusSources());
  }
  return globalThis.__piStatusBroadcaster;
}
