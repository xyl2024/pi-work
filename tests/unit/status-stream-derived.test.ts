// @vitest-environment jsdom
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { trackDerivedStatusValue } from "@/lib/client/status-stream-derived";
import { gitSummaryKey, type GitWorkingSummary } from "@/lib/shared/git-summary";
import type { BackgroundJobView } from "@/lib/shared/background-jobs";
import type { CwdStatus } from "@/lib/shared/status-stream-types";
import { useDerivedStatusValue } from "@/lib/client/status-stream-hooks";
import {
  createStatusStreamStore,
  type StatusStreamHandlers,
  type StatusStreamStore,
  type StatusStreamTransport,
} from "@/lib/client/status-stream";
import type { GlobalStatus } from "@/lib/shared/status-stream-types";
import { cwdTopic, type StatusFrame, type StatusTopic } from "@/lib/shared/status-stream";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface FakeConnection {
  handlers: StatusStreamHandlers;
  closed: boolean;
}

function globalStatus(running: number): GlobalStatus {
  return { scheduler: { running, finished: [] }, today: { tokens: 0, cost: 0 }, channels: { connected: 0, live: [] } };
}

const SUMMARY_A: GitWorkingSummary = { branch: "main", changedFiles: 1, additions: 2, deletions: 0 };
const SUMMARY_B: GitWorkingSummary = { branch: "main", changedFiles: 2, additions: 2, deletions: 0 };

function backgroundJob(jobId: string): BackgroundJobView {
  return {
    jobId,
    command: "sleep 1",
    cwd: "/repo",
    status: "running",
    exitCode: null,
    startedAt: 0,
    endedAt: null,
    output: "",
    outputTruncated: false,
  };
}

function cwdStatus(git: GitWorkingSummary, runningJobs: number): CwdStatus {
  return { git, jobs: { default: Array.from({ length: runningJobs }, (_, i) => backgroundJob(`job-${i}`)) } };
}

function fakeTransport() {
  const connections: FakeConnection[] = [];
  const transport: StatusStreamTransport = {
    open(_topics, handlers) {
      const connection: FakeConnection = { handlers, closed: false };
      connections.push(connection);
      return () => {
        connection.closed = true;
      };
    },
  };
  const latest = (): FakeConnection => {
    const connection = connections[connections.length - 1];
    if (!connection) throw new Error("no connection");
    return connection;
  };
  return {
    transport,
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

function storeWithTransport() {
  const fake = fakeTransport();
  const store = createStatusStreamStore(fake.transport);
  return { fake, store };
}

describe("derived status value tracker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires only when the derived value changes", () => {
    const { fake, store } = storeWithTransport();
    const onChange = vi.fn();
    const stop = trackDerivedStatusValue<GlobalStatus, number>(
      store,
      "global",
      (snapshot) => snapshot?.scheduler.running ?? 0,
      onChange,
    );
    fake.frame({ type: "global", revision: 1, status: globalStatus(1) });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(1);

    fake.frame({ type: "global", revision: 2, status: globalStatus(1) });
    expect(onChange).toHaveBeenCalledTimes(1);

    fake.frame({ type: "global", revision: 3, status: globalStatus(2) });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(2);

    stop();
  });

  it("includes the no-snapshot default in the same comparison", () => {
    const { fake, store } = storeWithTransport();
    const onChange = vi.fn();
    const stop = trackDerivedStatusValue<GlobalStatus, number>(
      store,
      "global",
      (snapshot) => snapshot?.scheduler.running ?? 0,
      onChange,
    );

    expect(onChange).not.toHaveBeenCalled();
    fake.frame({ type: "global", revision: 1, status: globalStatus(0) });
    expect(onChange).not.toHaveBeenCalled();

    fake.frame({ type: "global", revision: 2, status: globalStatus(1) });
    expect(onChange).toHaveBeenCalledTimes(1);

    stop();
  });

  it("compares derived values with Object.is", () => {
    const { fake, store } = storeWithTransport();
    const onChange = vi.fn();
    const stop = trackDerivedStatusValue<GlobalStatus, { running: number }>(
      store,
      "global",
      (snapshot) => ({ running: snapshot?.scheduler.running ?? 0 }),
      onChange,
    );

    fake.frame({ type: "global", revision: 1, status: globalStatus(1) });
    expect(onChange).toHaveBeenCalledTimes(1);

    fake.frame({ type: "global", revision: 2, status: globalStatus(1) });
    expect(onChange).toHaveBeenCalledTimes(2);

    stop();
  });

  it("fires once after a reconnect even when the derived value is unchanged", () => {
    const { fake, store } = storeWithTransport();
    const onChange = vi.fn();
    const stop = trackDerivedStatusValue<GlobalStatus, number>(
      store,
      "global",
      (snapshot) => snapshot?.scheduler.running ?? 0,
      onChange,
    );

    fake.frame({ type: "global", revision: 8, status: globalStatus(1) });
    expect(onChange).toHaveBeenCalledTimes(1);

    fake.fail();
    vi.advanceTimersByTime(1_000);
    fake.live();
    expect(onChange).toHaveBeenCalledTimes(1);

    fake.frame({ type: "global", revision: 1, status: globalStatus(1) });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(1);

    fake.frame({ type: "global", revision: 2, status: globalStatus(1) });
    expect(onChange).toHaveBeenCalledTimes(2);

    stop();
  });

  it("emits nothing between the disconnect and the next frame", () => {
    const { fake, store } = storeWithTransport();
    const onChange = vi.fn();
    const stop = trackDerivedStatusValue<GlobalStatus, number>(
      store,
      "global",
      (snapshot) => snapshot?.scheduler.running ?? 0,
      onChange,
    );

    fake.frame({ type: "global", revision: 8, status: globalStatus(1) });
    fake.fail();
    vi.advanceTimersByTime(30_000);
    fake.live();
    expect(onChange).toHaveBeenCalledTimes(1);

    stop();
  });

  it("stops firing after unsubscribe", () => {
    const { fake, store } = storeWithTransport();
    const onChange = vi.fn();
    const stop = trackDerivedStatusValue<GlobalStatus, number>(
      store,
      "global",
      (snapshot) => snapshot?.scheduler.running ?? 0,
      onChange,
    );

    fake.frame({ type: "global", revision: 1, status: globalStatus(1) });
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();

    fake.frame({ type: "global", revision: 2, status: globalStatus(2) });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("ignores background-job changes inside a cwd frame and only fires for the git summary", () => {
    const { fake, store } = storeWithTransport();
    const onChange = vi.fn();
    const stop = trackDerivedStatusValue<CwdStatus, string>(
      store,
      cwdTopic("/repo"),
      (snapshot) => gitSummaryKey(snapshot?.git),
      onChange,
    );

    fake.frame({ type: "cwd", topic: cwdTopic("/repo"), revision: 1, status: cwdStatus(SUMMARY_A, 1) });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(gitSummaryKey(SUMMARY_A));

    fake.frame({ type: "cwd", topic: cwdTopic("/repo"), revision: 2, status: cwdStatus(SUMMARY_A, 2) });
    expect(onChange).toHaveBeenCalledTimes(1);

    fake.frame({ type: "cwd", topic: cwdTopic("/repo"), revision: 3, status: cwdStatus(SUMMARY_B, 2) });
    expect(onChange).toHaveBeenCalledTimes(2);

    stop();
  });
});

describe("useDerivedStatusValue", () => {
  function useDerivedRunning(store: StatusStreamStore, topic: StatusTopic | null): number {
    return useDerivedStatusValue<GlobalStatus, number>(store, topic, (snapshot) => snapshot?.scheduler.running ?? 0);
  }

  function mount(store: StatusStreamStore, topic: StatusTopic | null): { values: number[]; unmount: () => void } {
    const values: number[] = [];
    function Component(): null {
      values.push(useDerivedRunning(store, topic));
      return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => {
      root.render(createElement(Component));
    });
    return {
      values,
      unmount: () => {
        act(() => root.unmount());
      },
    };
  }

  let root: Root | null = null;
  afterEach(() => {
    root?.unmount();
    root = null;
  });

  it("returns the default before the first frame and updates on derived change", () => {
    const { fake, store } = storeWithTransport();
    const mounted = mount(store, "global");
    expect(mounted.values).toEqual([0]);

    act(() => {
      fake.frame({ type: "global", revision: 1, status: globalStatus(3) });
    });
    expect(mounted.values).toEqual([0, 3]);

    act(() => {
      fake.frame({ type: "global", revision: 2, status: globalStatus(3) });
    });
    expect(mounted.values).toEqual([0, 3]);

    mounted.unmount();
    act(() => {
      fake.frame({ type: "global", revision: 3, status: globalStatus(9) });
    });
    expect(mounted.values).toEqual([0, 3]);
  });

  it("falls back to the default when the topic is null", () => {
    const { store } = storeWithTransport();
    const mounted = mount(store, null);
    expect(mounted.values).toEqual([0]);
    mounted.unmount();
  });
});
