import { describe, expect, it, vi } from "vitest";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { SessionRuntime } from "@/lib/shared/session-runtime";

const mocks = vi.hoisted(() => ({
  getRpcSession: vi.fn(),
  openSessionForRuntime: vi.fn(),
}));

vi.mock("@/lib/server/session-registry", () => ({ getRpcSession: mocks.getRpcSession }));
vi.mock("@/lib/server/session-runtime-open", () => ({ openSessionForRuntime: mocks.openSessionForRuntime }));

import { GET } from "@/app/api/agent/[id]/events/route";

const RETRY: SessionEvent = {
  type: "auto_retry_start",
  attempt: 1,
  maxAttempts: 3,
  delayMs: 4_000,
  errorMessage: "rate limited",
  entryId: "retry-entry-1",
  ts: 1_700_000_000_000,
};

function stubSession(sessionId: string, pendingRetry: SessionEvent | null): SessionRuntime {
  return {
    sessionId,
    isAlive: () => true,
    onEvent: () => () => {},
    onDestroy: () => () => {},
    emitTreeUpdate: () => {},
    snapshotLiveSystemPromptBatches: () => [],
    snapshotPendingModelRetry: () => pendingRetry,
  } as unknown as SessionRuntime;
}

async function readFrame(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<{ event?: unknown; done: boolean }> {
  const chunk = await reader.read();
  if (chunk.done) return { done: true };
  const text = new TextDecoder().decode(chunk.value);
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return { done: false, event: line ? JSON.parse(line.slice("data: ".length)) : null };
}

async function openStream(sessionId: string) {
  const response = await GET(new Request(`http://127.0.0.1/api/agent/${sessionId}/events`), {
    params: Promise.resolve({ id: sessionId }),
  });
  expect(response.status).toBe(200);
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  expect(await readFrame(reader)).toMatchObject({ event: { type: "connected", sessionId } });
  return reader;
}

describe("the event stream replayed on connect", () => {
  it("replays the scheduled model retry so a reload keeps its countdown", async () => {
    mocks.getRpcSession.mockReturnValue(stubSession("s1", RETRY));

    const reader = await openStream("s1");

    expect((await readFrame(reader)).event).toEqual(RETRY);
    await reader.cancel();
  });

  it("sends nothing extra when no retry is scheduled", async () => {
    mocks.getRpcSession.mockReturnValue(stubSession("s1", null));

    const reader = await openStream("s1");
    const next = await Promise.race([
      readFrame(reader).then((frame) => frame),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 50)),
    ]);

    expect(next).toBeNull();
    await reader.cancel();
  });
});
