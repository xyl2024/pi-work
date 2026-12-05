import { describe, expect, it, vi } from "vitest";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { SessionRuntime } from "@/lib/shared/session-runtime";

const mocks = vi.hoisted(() => ({
  resolveH5ChannelBySlug: vi.fn(),
  readH5SessionMapping: vi.fn(),
  touchH5SessionMapping: vi.fn(),
  touchH5Instance: vi.fn(),
  releaseH5Instance: vi.fn(),
  releaseH5InstanceBinding: vi.fn(),
  rejectPendingH5Permissions: vi.fn(),
  onH5SessionEnded: vi.fn(() => () => {}),
  ensureSession: vi.fn(),
  getRpcSession: vi.fn(),
}));

vi.mock("@/lib/server/open-api/credentials", () => ({
  resolveH5ChannelBySlug: mocks.resolveH5ChannelBySlug,
}));
vi.mock("@/lib/server/open-management/h5-sessions", () => ({
  readH5SessionMapping: mocks.readH5SessionMapping,
  touchH5SessionMapping: mocks.touchH5SessionMapping,
}));
vi.mock("@/lib/server/open-management/h5-instances", () => ({
  touchH5Instance: mocks.touchH5Instance,
  releaseH5Instance: mocks.releaseH5Instance,
}));
vi.mock("@/lib/server/open-management/h5-service", () => ({
  onH5SessionEnded: mocks.onH5SessionEnded,
  releaseH5InstanceBinding: mocks.releaseH5InstanceBinding,
  rejectPendingH5Permissions: mocks.rejectPendingH5Permissions,
  rpcH5SessionPort: { ensureSession: mocks.ensureSession },
}));
vi.mock("@/lib/server/session-registry", () => ({ getRpcSession: mocks.getRpcSession }));

import { GET } from "@/app/api/h5/[slug]/events/route";

interface StubSession {
  runtime: SessionRuntime;
  destroy(): void;
}

function stubSession(sessionId: string): StubSession {
  const listeners = new Set<(event: SessionEvent) => void>();
  const destroyCallbacks = new Set<() => void>();
  const session: StubSession = {
    runtime: {
      sessionId,
      isAlive: () => true,
      onEvent: (listener: (event: SessionEvent) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onDestroy: (callback: () => void) => {
        destroyCallbacks.add(callback);
        return () => destroyCallbacks.delete(callback);
      },
      snapshotPendingGates: () => [],
      emitTreeUpdate: () => {},
    } as unknown as SessionRuntime,
    destroy() {
      for (const callback of [...destroyCallbacks]) callback();
      destroyCallbacks.clear();
    },
  };
  return session;
}

async function readFrame(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<{ event?: unknown; done: boolean }> {
  const chunk = await reader.read();
  if (chunk.done) return { done: true };
  const text = new TextDecoder().decode(chunk.value);
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return { done: false, event: line ? JSON.parse(line.slice("data: ".length)) : null };
}

async function openStream(body: StubSession) {
  mocks.resolveH5ChannelBySlug.mockReturnValue({ cwd: "/work/demo", config: {} });
  mocks.readH5SessionMapping.mockReturnValue({ sessionId: body.runtime.sessionId, lastActiveAt: Date.now() });
  mocks.ensureSession.mockResolvedValue({ sessionId: body.runtime.sessionId });
  mocks.getRpcSession.mockReturnValue(body.runtime);

  const response = await GET(new Request("http://127.0.0.1/api/h5/demo/events?instance=i1"), {
    params: Promise.resolve({ slug: "demo" }),
  });
  expect(response.status).toBe(200);
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  expect(await readFrame(reader)).toMatchObject({
    event: { type: "connected", sessionId: body.runtime.sessionId },
  });
  return reader;
}

describe("the h5 event stream when the session runtime is lost", () => {
  it("ends with a single error frame and closes the stream", async () => {
    const session = stubSession("s1");
    const reader = await openStream(session);

    session.destroy();

    const lost = await readFrame(reader);
    expect(lost.event).toEqual({
      type: "prompt_failed",
      error: "会话运行时已丢失，请重新打开该会话",
    });
    expect(await reader.read()).toEqual({ done: true, value: undefined });
  });

  it("does not double-report when the runtime keeps dying", async () => {
    const session = stubSession("s1");
    const reader = await openStream(session);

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
});
