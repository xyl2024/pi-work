import type { StatusTopic } from "@/lib/shared/status-stream";

const listeners = new Map<StatusTopic, Set<() => void>>();

export function notifyStatus(topic: StatusTopic): void {
  const topicListeners = listeners.get(topic);
  if (!topicListeners) return;
  for (const listener of [...topicListeners]) listener();
}

export function onStatusChange(topic: StatusTopic, listener: () => void): () => void {
  let topicListeners = listeners.get(topic);
  if (!topicListeners) {
    topicListeners = new Set();
    listeners.set(topic, topicListeners);
  }
  topicListeners.add(listener);
  return () => {
    const current = listeners.get(topic);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listeners.delete(topic);
  };
}
