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

interface StubSession {
  runtime: SessionRuntime;
  emit(event: SessionEvent): void;
  destroy(): void;
  destroyCount: number;
}

function stubSession(sessionId: string): StubSession {
  const listeners = new Set<(event: SessionEvent) => void>();
  const destroyCallbacks = new Set<() => void>();
  const stub: StubSession = {
    destroyCount: 0,
    runtime: {
      sessionId,
      isAlive: () => stub.destroyCount === 0,
      onEvent: (listener: (event: SessionEvent) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onDestroy: (cb: () => void) => {
        destroyCallbacks.add(cb);
        return () => destroyCallbacks.delete(cb);
      },
      snapshotPendingGates: () => [],
      emitTreeUpdate: () => {},
    } as unknown as SessionRuntime,
    emit(event) {
      for (const listener of [...listeners]) listener(event);
    },
    destroy() {
      if (stub.destroyCount > 0) return;
      stub.destroyCount += 1;
      listeners.clear();
      for (const cb of [...destroyCallbacks]) cb();
      destroyCallbacks.clear();
    },
  };
  return stub;
}

async function readFrame(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<{ event?: unknown; done: boolean }> {
  const chunk = await reader.read();
  if (chunk.done) return { done: true };
  const text = new TextDecoder().decode(chunk.value);
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return { done: false, event: line ? JSON.parse(line.slice("data: ".length)) : null };
}

function eventsRequest(sessionId: string, signal?: AbortSignal): Request {
  return new Request(`http://127.0.0.1/api/agent/${sessionId}/events`, { signal });
}

async function openStream(sessionId: string, signal?: AbortSignal) {
  const response = await GET(eventsRequest(sessionId, signal), { params: Promise.resolve({ id: sessionId }) });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/event-stream");
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  expect(await readFrame(reader)).toMatchObject({ event: { type: "connected", sessionId } });
  return reader;
}

describe("the event stream when the session runtime is lost", () => {
  it("ends with a single error frame and closes the stream", async () => {
    const session = stubSession("s1");
    mocks.getRpcSession.mockReturnValue(session.runtime);
    const reader = await openStream("s1");

    session.destroy();

    const lost = await readFrame(reader);
    expect(lost.event).toEqual({
      type: "prompt_failed",
      error: "会话运行时已丢失，请重新打开该会话",
    });
    expect(await reader.read()).toEqual({ done: true, value: undefined });
    expect(session.destroyCount).toBe(1);
  });

  it("does not double-report when the runtime keeps dying", async () => {
    const session = stubSession("s1");
    mocks.getRpcSession.mockReturnValue(session.runtime);
    const reader = await openStream("s1");

    session.destroy();
    session.destroy();

    const frames: unknown[] = [];
    for (;;) {
      const next = await readFrame(reader);
      if (next.done) break;
      frames.push(next.event);
    }
    expect(frames.filter((frame) => (frame as { type?: string }).type === "prompt_failed")).toHaveLength(1);
  });

  it("replays recent live system prompt batches after the connected frame", async () => {
    const session = stubSession("s1");
    const event = {
      type: "system_prompt_batch",
      batch: {
        id: "entry-1:role",
        entryId: "entry-1",
        channel: "default",
        initial: true,
        segment: { id: "role", labelKey: "Role", mono: false, status: "added" },
        text: "ROLE TEXT",
      },
    } as const;
    (session.runtime as { snapshotLiveSystemPromptBatches?: () => unknown[] }).snapshotLiveSystemPromptBatches = () => [
      event,
    ];
    mocks.getRpcSession.mockReturnValue(session.runtime);
    const reader = await openStream("s1");

    expect(await readFrame(reader)).toMatchObject({ event });

    session.destroy();
  });

  it("closes quietly when the browser walks away", async () => {
    const session = stubSession("s1");
    mocks.getRpcSession.mockReturnValue(session.runtime);
    const controller = new AbortController();
    const reader = await openStream("s1", controller.signal);

    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(await reader.read()).toEqual({ done: true, value: undefined });
  });
});
