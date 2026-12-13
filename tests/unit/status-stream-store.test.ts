import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStatusStreamStore,
  type StatusStreamConnectionState,
  type StatusStreamHandlers,
  type StatusStreamStore,
  type StatusStreamTransport,
} from "@/lib/client/status-stream";
import type { GlobalStatus, SessionStatus } from "@/lib/shared/status-stream-types";
import type { StatusFrame, StatusTopic } from "@/lib/shared/status-stream";

interface FakeConnection {
  topics: StatusTopic[];
  handlers: StatusStreamHandlers;
  closed: boolean;
}

function globalStatus(running: number): GlobalStatus {
  return { scheduler: { running, finished: [] }, today: { tokens: 0, cost: 0 }, channels: { connected: 0, live: [] } };
}

function fakeTransport() {
  const connections: FakeConnection[] = [];
  const transport: StatusStreamTransport = {
    open(topics, handlers) {
      const connection: FakeConnection = { topics: [...topics], handlers, closed: false };
      connections.push(connection);
      return () => {
        connection.closed = true;
      };
    },
  };
  const latest = (): FakeConnection => connections[connections.length - 1];
  return {
    transport,
    connections,
    latest,
    live(): void {
      latest().handlers.onConnection("live");
    },
    fail(): void {
      latest().handlers.onConnection("connecting");
    },
    frame(frame: StatusFrame): void {
      latest().handlers.onFrame(frame);
    },
  };
}

function trackConnection(store: StatusStreamStore): StatusStreamConnectionState[] {
  const states: StatusStreamConnectionState[] = [];
  store.subscribeConnection(() => states.push(store.getConnection()));
  return states;
}

describe("status stream store subscriptions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens nothing until something subscribes", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);

    expect(fake.connections).toHaveLength(0);
    const stop = store.subscribe("global", () => {});
    expect(fake.connections).toHaveLength(1);
    stop();
  });

  it("carries the whole subscription set in the connection", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);

    const stopGlobal = store.subscribe("global", () => {});
    const stopSession = store.subscribe("session", () => {});

    expect(fake.connections).toHaveLength(2);
    expect(fake.connections[0].closed).toBe(true);
    expect([...fake.latest().topics].sort()).toEqual(["global", "session"]);

    stopGlobal();
    expect(fake.connections).toHaveLength(3);
    expect(fake.latest().topics).toEqual(["session"]);

    stopSession();
    expect(fake.latest().closed).toBe(true);
  });

  it("does not reconnect when a second listener joins a topic that is already subscribed", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);

    const stopFirst = store.subscribe("global", () => {});
    const stopSecond = store.subscribe("global", () => {});

    expect(fake.connections).toHaveLength(1);
    stopFirst();
    expect(fake.connections).toHaveLength(1);
    stopSecond();
  });

  it("subscribes each topic once even when it is requested twice", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);

    const stop = store.subscribe("cwd:/work", () => {});
    const stopAgain = store.subscribe("cwd:/work", () => {});

    expect(fake.connections).toHaveLength(1);
    stop();
    stopAgain();
  });
});

describe("status stream store frames", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hands each frame to the listeners of its topic only", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const globalListeners = vi.fn();
    const sessionListeners = vi.fn();
    const stopGlobal = store.subscribe("global", globalListeners);
    const stopSession = store.subscribe("session", sessionListeners);

    fake.frame({ type: "global", revision: 1, status: globalStatus(1) });

    expect(globalListeners).toHaveBeenCalledTimes(1);
    expect(sessionListeners).not.toHaveBeenCalled();
    expect(store.getSnapshot<GlobalStatus>("global")).toEqual(globalStatus(1));
    expect(store.getSnapshot<SessionStatus>("session")).toBeUndefined();

    stopGlobal();
    stopSession();
  });

  it("drops frames that are not newer than the one already held", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const listener = vi.fn();
    const stop = store.subscribe("global", listener);

    fake.frame({ type: "global", revision: 4, status: globalStatus(4) });
    fake.frame({ type: "global", revision: 4, status: globalStatus(9) });
    fake.frame({ type: "global", revision: 3, status: globalStatus(9) });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot<GlobalStatus>("global")).toEqual(globalStatus(4));

    fake.frame({ type: "global", revision: 5, status: globalStatus(5) });
    expect(store.getSnapshot<GlobalStatus>("global")).toEqual(globalStatus(5));
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });

  it("reads the revision of the latest frame held per topic", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const stopGlobal = store.subscribe("global", () => {});
    const stopSession = store.subscribe("session", () => {});

    expect(store.getRevision("global")).toBeNull();
    fake.frame({ type: "global", revision: 7, status: globalStatus(1) });

    expect(store.getRevision("global")).toBe(7);
    expect(store.getRevision("session")).toBeNull();

    stopGlobal();
    stopSession();
  });

  it("does not move the revision when a same-or-older frame is dropped", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const stop = store.subscribe("global", () => {});

    fake.frame({ type: "global", revision: 4, status: globalStatus(4) });
    fake.frame({ type: "global", revision: 4, status: globalStatus(9) });
    fake.frame({ type: "global", revision: 3, status: globalStatus(9) });

    expect(store.getRevision("global")).toBe(4);

    stop();
  });

  it("clears the revision on reconnect so consumers treat it as changed", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const stop = store.subscribe("global", () => {});

    fake.frame({ type: "global", revision: 8, status: globalStatus(8) });
    expect(store.getRevision("global")).toBe(8);

    fake.fail();
    vi.advanceTimersByTime(1_000);

    expect(store.getRevision("global")).toBeNull();
    expect(store.getSnapshot<GlobalStatus>("global")).toEqual(globalStatus(8));

    fake.frame({ type: "global", revision: 1, status: globalStatus(2) });
    expect(store.getRevision("global")).toBe(1);

    stop();
  });

  it("takes the revision baseline from the first frame of a new connection", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const stop = store.subscribe("global", () => {});

    fake.frame({ type: "global", revision: 8, status: globalStatus(8) });
    fake.fail();
    vi.advanceTimersByTime(1_000);
    fake.frame({ type: "global", revision: 1, status: globalStatus(2) });

    expect(store.getSnapshot<GlobalStatus>("global")).toEqual(globalStatus(2));
    stop();
  });

  it("keeps the snapshot of a topic it still subscribes to when another one is dropped", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const stopGlobal = store.subscribe("global", () => {});
    const stopCwd = store.subscribe("cwd:/work", () => {});

    fake.frame({ type: "global", revision: 1, status: globalStatus(2) });
    fake.frame({
      type: "cwd",
      topic: "cwd:/work",
      revision: 1,
      status: { git: { branch: "main", changedFiles: 0, additions: 0, deletions: 0 }, jobs: {} },
    });
    stopCwd();

    expect(fake.latest().topics).toEqual(["global"]);
    expect(store.getSnapshot<GlobalStatus>("global")).toEqual(globalStatus(2));
    stopGlobal();
  });
});

describe("status stream store connection state", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports live once the connection opens", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const states = trackConnection(store);
    const stop = store.subscribe("global", () => {});

    expect(store.getConnection()).toBe("connecting");
    fake.live();

    expect(store.getConnection()).toBe("live");
    expect(states).toEqual(["live"]);
    stop();
  });

  it("stays silent while the backoff window is still open", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const states = trackConnection(store);
    const stop = store.subscribe("global", () => {});
    fake.live();

    fake.fail();
    vi.advanceTimersByTime(1_000);
    fake.fail();
    vi.advanceTimersByTime(2_000);

    expect(store.getConnection()).toBe("live");
    expect(states).toEqual(["live"]);
    stop();
  });

  it("gives up into unavailable only after the retries keep failing past the cap", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const states = trackConnection(store);
    const stop = store.subscribe("global", () => {});
    fake.live();

    for (let round = 0; round < 6 && store.getConnection() !== "unavailable"; round += 1) {
      fake.fail();
      vi.advanceTimersByTime(15_000);
    }

    expect(store.getConnection()).toBe("unavailable");
    expect(states).toEqual(["live", "unavailable"]);
    stop();
  });

  it("comes back to live on the first successful reconnect", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const stop = store.subscribe("global", () => {});
    fake.live();
    for (let round = 0; round < 6 && store.getConnection() !== "unavailable"; round += 1) {
      fake.fail();
      vi.advanceTimersByTime(15_000);
    }

    fake.live();

    expect(store.getConnection()).toBe("live");
    stop();
  });

  it("closes the socket and forgets the retry when the last subscriber leaves", () => {
    const fake = fakeTransport();
    const store = createStatusStreamStore(fake.transport);
    const stop = store.subscribe("global", () => {});
    fake.live();
    fake.fail();

    stop();
    vi.advanceTimersByTime(60_000);

    expect(fake.connections).toHaveLength(1);
    expect(fake.connections[0].closed).toBe(true);
    expect(store.getConnection()).toBe("connecting");
  });
});
