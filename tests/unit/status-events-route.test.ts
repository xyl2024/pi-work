import { beforeEach, describe, expect, it, vi } from "vitest";

const sourcesMocks = vi.hoisted(() => ({ createStatusSources: vi.fn() }));

vi.mock("@/lib/server/status-stream/sources", () => ({
  createStatusSources: sourcesMocks.createStatusSources,
}));

import { GET } from "@/app/api/status/events/route";
import { notifyStatus } from "@/lib/server/status-stream/events";
import { splitSseEvents } from "@/lib/shared/sse";
import type { StatusFrame } from "@/lib/shared/status-stream";
import type { GlobalStatus } from "@/lib/shared/status-stream-types";

const GLOBAL_STATUS: GlobalStatus = {
  scheduler: { running: 1, finished: [{ status: "error", endedAt: 42 }] },
  today: { tokens: 0, cost: 0 },
  channels: { connected: 0, live: [] },
};

function fakeFactory() {
  let status: GlobalStatus = GLOBAL_STATUS;
  const triggers = new Set<() => void>();
  const snapshot = vi.fn(() => status);
  const dispose = vi.fn(() => triggers.clear());
  const factory = vi.fn((topic: string) => {
    if (topic !== "global") throw new Error(`unexpected topic ${topic}`);
    return {
      snapshot,
      subscribe: (onChange: () => void) => {
        triggers.add(onChange);
        return () => {
          triggers.delete(onChange);
        };
      },
      dispose,
    };
  });
  return {
    factory,
    snapshot,
    dispose,
    setStatus(next: GlobalStatus): void {
      status = next;
      for (const trigger of [...triggers]) trigger();
    },
  };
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
  sourcesMocks.createStatusSources.mockReset();
});

describe("status events route", () => {
  it("answers with an event stream that proxies must not buffer", async () => {
    const fake = fakeFactory();
    sourcesMocks.createStatusSources.mockReturnValue(fake.factory);
    const { abort, response } = open("?topics=global");
    const res = await response;

    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(res.headers.get("x-accel-buffering")).toBe("no");

    abort.abort();
  });

  it("pushes the current snapshot as the first frame of a subscription", async () => {
    const fake = fakeFactory();
    sourcesMocks.createStatusSources.mockReturnValue(fake.factory);
    const { abort, response } = open("?topics=global");
    const reader = (await response).body!.getReader();

    const frame = await readFrame(reader);

    expect(frame).toEqual({ type: "global", revision: 1, status: GLOBAL_STATUS });

    abort.abort();
  });

  it("pushes a new frame when the topic reports a change", async () => {
    const fake = fakeFactory();
    sourcesMocks.createStatusSources.mockReturnValue(fake.factory);
    const { abort, response } = open("?topics=global");
    const reader = (await response).body!.getReader();
    await readFrame(reader);

    const next: GlobalStatus = { scheduler: { running: 0, finished: [] }, today: { tokens: 0, cost: 0 }, channels: { connected: 0, live: [] } };
    fake.setStatus(next);
    notifyStatus("global");
    const frame = await readFrame(reader);

    expect(frame).toEqual({ type: "global", revision: 2, status: next });

    abort.abort();
  });

  it("releases the subscription when the client goes away", async () => {
    const fake = fakeFactory();
    sourcesMocks.createStatusSources.mockReturnValue(fake.factory);
    const { abort, response } = open("?topics=global");
    const reader = (await response).body!.getReader();
    await readFrame(reader);

    abort.abort();
    fake.setStatus({ scheduler: { running: 7, finished: [] }, today: { tokens: 0, cost: 0 }, channels: { connected: 0, live: [] } });
    notifyStatus("global");

    expect(fake.dispose).toHaveBeenCalledTimes(1);
    expect(await reader.read()).toEqual({ done: true, value: undefined });
  });

  it("opens no data source when the connection asks for nothing", async () => {
    const fake = fakeFactory();
    sourcesMocks.createStatusSources.mockReturnValue(fake.factory);
    const { abort, response } = open("");
    const reader = (await response).body!.getReader();

    expect(fake.factory).not.toHaveBeenCalled();
    abort.abort();
    expect(await reader.read()).toEqual({ done: true, value: undefined });
  });
});
