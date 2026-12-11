import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sourcesMocks = vi.hoisted(() => ({ createStatusSources: vi.fn() }));

vi.mock("@/lib/server/status-stream/sources", () => ({
  createStatusSources: sourcesMocks.createStatusSources,
}));

import { GET } from "@/app/api/h5/[slug]/status-events/route";
import { enableH5Entry } from "@/lib/server/open-api/credentials";
import { splitSseEvents } from "@/lib/shared/sse";
import type { StatusFrame } from "@/lib/shared/status-stream";
import type { CwdStatus } from "@/lib/shared/status-stream-types";

const GIT_SUMMARY = { branch: "main", changedFiles: 2, additions: 5, deletions: 1 };

const CWD_STATUS: CwdStatus = { git: GIT_SUMMARY, jobs: {} };

function fakeFactory() {
  const snapshot = vi.fn(async () => CWD_STATUS);
  const dispose = vi.fn();
  const triggers = new Set<() => void>();
  const factory = vi.fn(() => ({
    snapshot,
    subscribe: (onChange: () => void) => {
      triggers.add(onChange);
      return () => {
        triggers.delete(onChange);
      };
    },
    dispose,
  }));
  return {
    factory,
    snapshot,
    dispose,
    fire(): void {
      for (const trigger of [...triggers]) trigger();
    },
  };
}

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  delete (globalThis as { __piStatusBroadcaster?: unknown }).__piStatusBroadcaster;
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-status-events-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  sourcesMocks.createStatusSources.mockReset();
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function openChannel(cwd: string): string {
  const slug = enableH5Entry(cwd).h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

function open(slug: string, query: string) {
  const abort = new AbortController();
  const response = GET(
    new Request(`http://localhost:30143/api/h5/${slug}/status-events${query}`, { signal: abort.signal }),
    { params: Promise.resolve({ slug }) },
  );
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

describe("h5 status events route", () => {
  it("404s for a slug whose channel is not open", async () => {
    const { response } = open("nope", "");

    expect((await response).status).toBe(404);
  });

  it("refuses topics other than the channel cwd", async () => {
    const fake = fakeFactory();
    sourcesMocks.createStatusSources.mockReturnValue(fake.factory);
    const slug = openChannel("/work/demo");

    const { response } = open(slug, `?topics=${encodeURIComponent("cwd:/etc")}`);

    expect((await response).status).toBe(403);
    expect(fake.factory).not.toHaveBeenCalled();
  });

  it("answers with an event stream that proxies must not buffer", async () => {
    const fake = fakeFactory();
    sourcesMocks.createStatusSources.mockReturnValue(fake.factory);
    const slug = openChannel("/work/demo");

    const { abort, response } = open(slug, `?topics=${encodeURIComponent("cwd:/work/demo")}`);
    const res = await response;

    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(res.headers.get("x-accel-buffering")).toBe("no");

    abort.abort();
  });

  it("pushes the channel cwd snapshot as the first frame", async () => {
    const fake = fakeFactory();
    sourcesMocks.createStatusSources.mockReturnValue(fake.factory);
    const slug = openChannel("/work/demo");

    const { abort, response } = open(slug, `?topics=${encodeURIComponent("cwd:/work/demo")}`);
    const reader = (await response).body!.getReader();

    const frame = await readFrame(reader);

    expect(frame).toEqual({
      type: "cwd",
      topic: "cwd:/work/demo",
      revision: 1,
      status: CWD_STATUS,
    });
    expect(fake.factory).toHaveBeenCalledWith("cwd:/work/demo");

    abort.abort();
  });

  it("releases the subscription when the phone goes away", async () => {
    const fake = fakeFactory();
    sourcesMocks.createStatusSources.mockReturnValue(fake.factory);
    const slug = openChannel("/work/demo");

    const { abort, response } = open(slug, `?topics=${encodeURIComponent("cwd:/work/demo")}`);
    const reader = (await response).body!.getReader();
    await readFrame(reader);

    abort.abort();

    expect(fake.dispose).toHaveBeenCalledTimes(1);
    expect(await reader.read()).toEqual({ done: true, value: undefined });
  });
});
