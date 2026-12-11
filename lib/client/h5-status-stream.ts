"use client";

import { statusTopicParam, type StatusTopic } from "@/lib/shared/status-stream";
import {
  createStatusStreamStore,
  eventSourceTransport,
  type StatusStreamStore,
  type StatusStreamTransport,
} from "./status-stream";

export function h5StatusEventsPath(slug: string, topics: readonly StatusTopic[]): string {
  return `/api/h5/${encodeURIComponent(slug)}/status-events?topics=${statusTopicParam(topics)}`;
}

export function createH5StatusStream(
  slug: string,
  transport: StatusStreamTransport = eventSourceTransport((topics) =>
    h5StatusEventsPath(slug, topics),
  ),
): StatusStreamStore {
  return createStatusStreamStore(transport);
}

const streams = new Map<string, StatusStreamStore>();

export function h5StatusStream(slug: string): StatusStreamStore {
  const existing = streams.get(slug);
  if (existing) return existing;
  const created = createH5StatusStream(slug);
  streams.set(slug, created);
  return created;
}
