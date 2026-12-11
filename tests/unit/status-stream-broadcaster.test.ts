import { describe, expect, it, vi } from "vitest";

import { createStatusBroadcaster, type StatusSource } from "@/lib/server/status-stream/broadcaster";
import type { GlobalStatus, SessionStatus } from "@/lib/shared/status-stream-types";
import type { StatusFrame } from "@/lib/shared/status-stream";

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function globalStatus(running: number): GlobalStatus {
  return { scheduler: { running, finished: [] }, today: { tokens: 0, cost: 0 }, channels: { connected: 0, live: [] } };
}

function sessionStatus(count: number): SessionStatus {
  return {
    sessions: [],
    active: Array.from({ length: count }, (_, index) => ({ id: `s${index}`, title: "t", cwd: "/w" })),
  };
}

function fakeSource<T>(read: () => T) {
  const triggers = new Set<() => void>();
  const source: StatusSource<T> = {
    snapshot: vi.fn(() => read()),
    subscribe: vi.fn((onChange: () => void) => {
      triggers.add(onChange);
      return () => {
        triggers.delete(onChange);
      };
    }),
    dispose: vi.fn(() => {
      triggers.clear();
    }),
  };
  return {
    source,
    trigger(): void {
      for (const onChange of [...triggers]) onChange();
    },
  };
}

describe("status broadcaster first frame", () => {
  it("delivers the current snapshot asynchronously to the first subscriber", async () => {
    const { source } = fakeSource(() => globalStatus(1));
    const broadcaster = createStatusBroadcaster(() => source);
    const frames: StatusFrame[] = [];

    broadcaster.subscribe(["global"], (frame) => frames.push(frame));

    expect(frames).toEqual([]);
    await tick();
    expect(frames).toEqual([{ type: "global", revision: 1, status: globalStatus(1) }]);
  });

  it("creates the source only once the first subscriber arrives", async () => {
    const factory = vi.fn(() => fakeSource(() => globalStatus(0)).source);
    const broadcaster = createStatusBroadcaster(factory);

    expect(factory).not.toHaveBeenCalled();
    const stop = broadcaster.subscribe(["global"], () => {});
    await tick();
    expect(factory).toHaveBeenCalledTimes(1);
    stop();
  });

  it("tags each frame with the topic it came from", async () => {
    const factory = vi.fn(
      (topic: string) => fakeSource(() => (topic === "session" ? sessionStatus(1) : globalStatus(0))).source,
    );
    const broadcaster = createStatusBroadcaster(factory);
    const frames: StatusFrame[] = [];

    const stop = broadcaster.subscribe(["global", "session"], (frame) => frames.push(frame));
    await tick();

    expect(frames.map((frame) => frame.type).sort()).toEqual(["global", "session"]);
    stop();
  });

  it("delivers the current snapshot to a subscriber that arrives after the first one", async () => {
    const { source } = fakeSource(() => globalStatus(4));
    const broadcaster = createStatusBroadcaster(() => source);
    const first: StatusFrame[] = [];
    const late: StatusFrame[] = [];

    const stopFirst = broadcaster.subscribe(["global"], (frame) => first.push(frame));
    await tick();
    const stopLate = broadcaster.subscribe(["global"], (frame) => late.push(frame));

    expect(late.map((frame) => frame.status)).toEqual([globalStatus(4)]);
    expect(late[0].revision).toBeGreaterThan(first[0].revision);
    stopFirst();
    stopLate();
  });

  it("gives every subscriber of a shared topic the next change", async () => {
    const { source, trigger } = fakeSource(() => globalStatus(0));
    const broadcaster = createStatusBroadcaster(() => source);
    const first: StatusFrame[] = [];
    const second: StatusFrame[] = [];

    const stopFirst = broadcaster.subscribe(["global"], (frame) => first.push(frame));
    const stopSecond = broadcaster.subscribe(["global"], (frame) => second.push(frame));
    await tick();
    trigger();
    await tick();

    expect(first.map((frame) => frame.revision)).toEqual([1, 2]);
    expect(second.map((frame) => frame.revision)).toEqual([1, 2]);
    stopFirst();
    stopSecond();
  });
});

describe("status broadcaster revisions", () => {
  it("pushes a new revision whenever the source reports a change", async () => {
    const { source, trigger } = fakeSource(() => globalStatus(2));
    const broadcaster = createStatusBroadcaster(() => source);
    const frames: StatusFrame[] = [];

    const stop = broadcaster.subscribe(["global"], (frame) => frames.push(frame));
    await tick();
    trigger();
    await tick();

    expect(frames.map((frame) => frame.revision)).toEqual([1, 2]);
    expect(frames[1].status).toEqual(globalStatus(2));
    stop();
  });

  it("merges changes that arrive in the same round into one frame", async () => {
    let running = 1;
    const { source, trigger } = fakeSource(() => globalStatus(running));
    const broadcaster = createStatusBroadcaster(() => source);
    const frames: StatusFrame[] = [];

    const stop = broadcaster.subscribe(["global"], (frame) => frames.push(frame));
    await tick();
    running = 3;
    trigger();
    trigger();
    trigger();
    await tick();

    expect(frames.map((frame) => frame.revision)).toEqual([1, 2]);
    expect(frames[1].status).toEqual(globalStatus(3));
    stop();
  });

  it("keeps the revision counter of a topic across a full unsubscribe", async () => {
    const { source } = fakeSource(() => globalStatus(0));
    const broadcaster = createStatusBroadcaster(() => source);
    const frames: StatusFrame[] = [];

    const stopFirst = broadcaster.subscribe(["global"], () => {});
    await tick();
    stopFirst();

    const stop = broadcaster.subscribe(["global"], (frame) => frames.push(frame));
    await tick();

    expect(frames.map((frame) => frame.revision)).toEqual([2]);
    stop();
  });

  it("numbers each topic on its own", async () => {
    const factory = (topic: string) =>
      fakeSource(() => (topic === "session" ? sessionStatus(0) : globalStatus(0))).source;
    const broadcaster = createStatusBroadcaster(factory);
    const frames: StatusFrame[] = [];

    const stop = broadcaster.subscribe(["global", "session"], (frame) => frames.push(frame));
    await tick();

    expect(frames.map((frame) => [frame.type, frame.revision])).toEqual([
      ["global", 1],
      ["session", 1],
    ]);
    stop();
  });
});

describe("status broadcaster reference counting", () => {
  it("stops pushing to a listener that unsubscribed", async () => {
    const { source, trigger } = fakeSource(() => globalStatus(1));
    const broadcaster = createStatusBroadcaster(() => source);
    const kept: StatusFrame[] = [];
    const dropped: StatusFrame[] = [];

    const stopDropped = broadcaster.subscribe(["global"], (frame) => dropped.push(frame));
    const stopKept = broadcaster.subscribe(["global"], (frame) => kept.push(frame));
    await tick();
    stopDropped();
    trigger();
    await tick();

    expect(dropped).toHaveLength(1);
    expect(kept).toHaveLength(2);
    stopKept();
  });

  it("disposes the source when the last subscriber leaves and stops asking for snapshots", async () => {
    const { source, trigger } = fakeSource(() => globalStatus(1));
    const broadcaster = createStatusBroadcaster(() => source);

    const stopFirst = broadcaster.subscribe(["global"], () => {});
    const stopSecond = broadcaster.subscribe(["global"], () => {});
    await tick();
    stopFirst();
    expect(source.dispose).not.toHaveBeenCalled();
    stopSecond();

    expect(source.dispose).toHaveBeenCalledTimes(1);
    const callsAfterDispose = vi.mocked(source.snapshot).mock.calls.length;
    trigger();
    await tick();
    expect(vi.mocked(source.snapshot).mock.calls.length).toBe(callsAfterDispose);
  });

  it("keeps a topic alive while another connection still subscribes to it", async () => {
    const { source } = fakeSource(() => globalStatus(1));
    const factory = vi.fn(() => source);
    const broadcaster = createStatusBroadcaster(factory);

    const stopA = broadcaster.subscribe(["global"], () => {});
    const stopB = broadcaster.subscribe(["global"], () => {});
    await tick();
    stopA();

    expect(factory).toHaveBeenCalledTimes(1);
    expect(source.dispose).not.toHaveBeenCalled();
    stopB();
    expect(source.dispose).toHaveBeenCalledTimes(1);
  });

  it("removes only the caller's topics from a multi-topic subscription", async () => {
    const sources = new Map<string, ReturnType<typeof fakeSource>>();
    const factory = vi.fn((topic: string) => {
      const made = fakeSource(() => (topic === "session" ? sessionStatus(0) : globalStatus(0)));
      sources.set(topic, made);
      return made.source;
    });
    const broadcaster = createStatusBroadcaster(factory);

    const stopOther = broadcaster.subscribe(["global"], () => {});
    const stopBoth = broadcaster.subscribe(["global", "session"], () => {});
    await tick();
    stopBoth();

    expect(sources.get("session")?.source.dispose).toHaveBeenCalledTimes(1);
    expect(sources.get("global")?.source.dispose).not.toHaveBeenCalled();
    stopOther();
    expect(sources.get("global")?.source.dispose).toHaveBeenCalledTimes(1);
  });

  it("survives a source whose snapshot rejects", async () => {
    const source: StatusSource = {
      snapshot: vi.fn(() => Promise.reject(new Error("boom"))),
      subscribe: () => () => {},
      dispose: () => {},
    };
    const broadcaster = createStatusBroadcaster(() => source);
    const frames: StatusFrame[] = [];

    const stop = broadcaster.subscribe(["global"], (frame) => frames.push(frame));
    await tick();

    expect(frames).toEqual([]);
    stop();
  });
});
