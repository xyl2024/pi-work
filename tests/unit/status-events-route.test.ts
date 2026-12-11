import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/status/events/route";
import { createStatusBroadcaster, type StatusSourceFactory } from "@/lib/server/status-stream/broadcaster";
import { splitSseEvents } from "@/lib/shared/sse";
import type { StatusFrame } from "@/lib/shared/status-stream";
import type { GlobalStatus } from "@/lib/shared/status-stream-types";

const GLOBAL_STATUS: GlobalStatus = {
  scheduler: { running: 1, finished: [{ status: "error", endedAt: 42 }] },
  today: { tokens: 0, cost: 0 },
  channels: { connected: 0, live: [] },
};

function globalSource() {
  let status: GlobalStatus = GLOBAL_STATUS;
  const triggers = new Set<() => void>();
  const dispose = vi.fn(() => triggers.clear());
  const factory: StatusSourceFactory = (topic) => {
    if (topic !== "global") throw new Error(`unexpected topic ${topic}`);
    return {
      snapshot: () => status,
      subscribe: (onChange) => {
        triggers.add(onChange);
        return () => {
          triggers.delete(onChange);
        };
      },
      dispose,
    };
  };
  return {
    factory,
    dispose,
    setStatus(next: GlobalStatus): void {
      status = next;
      for (const trigger of [...triggers]) trigger();
    },
  };
}

function installBroadcaster(factory: StatusSourceFactory): void {
  globalThis.__piStatusBroadcaster = createStatusBroadcaster(factory);
}

function open(query: string) {
  const abort = new AbortController();
  const response = GET(new Request(`http://localhost:30143/api/status/events${query}`, { signal: abort.signal }));
  return { abort, response };
}

async function readFrame(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<StatusFrame | null> {
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) return null;
    buffer += decoder.decode(chunk.value, { stream: true });
    const { events, rest } = splitSseEvents(buffer);
    if (events.length > 0) {
      buffer = rest;
      return JSON.parse(events[0]) as StatusFrame;
    }
  }
}

beforeEach(() => {
  delete (globalThis as { __piStatusBroadcaster?: unknown }).__piStatusBroadcaster;
});

describe("status events route", () => {
  it("answers with an event stream that proxies must not buffer", async () => {
    installBroadcaster(globalSource().factory);
    const { abort, response } = open("?topics=global");
    const res = await response;

    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(res.headers.get("x-accel-buffering")).toBe("no");

    abort.abort();
  });

  it("pushes the current snapshot as the first frame of a subscription", async () => {
    installBroadcaster(globalSource().factory);
    const { abort, response } = open("?topics=global");
    const reader = (await response).body!.getReader();

    const frame = await readFrame(reader);

    expect(frame).toEqual({ type: "global", revision: 1, status: GLOBAL_STATUS });

    abort.abort();
  });

  it("pushes a new frame when the topic reports a change", async () => {
    const source = globalSource();
    installBroadcaster(source.factory);
    const { abort, response } = open("?topics=global");
    const reader = (await response).body!.getReader();
    await readFrame(reader);

    const next: GlobalStatus = {
      scheduler: { running: 0, finished: [] },
      today: { tokens: 0, cost: 0 },
      channels: { connected: 0, live: [] },
    };
    source.setStatus(next);
    const frame = await readFrame(reader);

    expect(frame).toEqual({ type: "global", revision: 2, status: next });

    abort.abort();
  });

  it("pushes the current snapshot to every connection, not just the first", async () => {
    installBroadcaster(globalSource().factory);
    const first = open("?topics=global");
    const firstReader = (await first.response).body!.getReader();
    await readFrame(firstReader);

    const second = open("?topics=global");
    const secondReader = (await second.response).body!.getReader();
    const frame = await readFrame(secondReader);

    expect(frame?.status).toEqual(GLOBAL_STATUS);

    first.abort.abort();
    second.abort.abort();
  });

  it("releases the subscription when the client goes away", async () => {
    const source = globalSource();
    installBroadcaster(source.factory);
    const { abort, response } = open("?topics=global");
    const reader = (await response).body!.getReader();
    await readFrame(reader);

    abort.abort();

    expect(await reader.read()).toEqual({ done: true, value: undefined });
    expect(source.dispose).toHaveBeenCalled();
  });

  it("closes a connection that asks for nothing", async () => {
    installBroadcaster(globalSource().factory);
    const { abort, response } = open("");
    const reader = (await response).body!.getReader();

    abort.abort();
    expect(await reader.read()).toEqual({ done: true, value: undefined });
  });
});
