import type { SessionStreamingReader } from "@/lib/shared/streaming-snapshot";
import { getStreamingSnapshot, subscribeStreaming } from "@/hooks/streamingMessageStore";

export function tabStreamingReader(tabId: string | undefined): SessionStreamingReader {
  const key = tabId ?? "default";
  return {
    subscribe: (listener) => subscribeStreaming(key, listener),
    getSnapshot: () => getStreamingSnapshot(key),
  };
}
