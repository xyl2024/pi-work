import { beforeEach, describe, expect, it, vi } from "vitest";
import { statusStream } from "@/lib/client/status-stream";

vi.mock("@/lib/client/scheduler-io", () => ({
  fetchScheduledTasks: vi.fn(async () => []),
  fetchSchedulerModelMeta: vi.fn(async () => null),
}));

import { fetchScheduledTasks } from "@/lib/client/scheduler-io";
import { schedulerPanel } from "@/lib/client/scheduler-panel";

const fetchTasks = fetchScheduledTasks as ReturnType<typeof vi.fn>;

let frameListener: (() => void) | null = null;
let resolvers: Array<() => void> = [];

function fetchCount(): number {
  return fetchTasks.mock.calls.length;
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function deliverRevision(revision: number | null): void {
  vi.spyOn(statusStream, "getRevision").mockReturnValue(revision);
  frameListener?.();
}

function flushPending(): void {
  for (const resolve of resolvers) resolve();
  resolvers = [];
}

beforeEach(() => {
  vi.restoreAllMocks();
  frameListener = null;
  resolvers = [];
  schedulerPanel.release();
  fetchTasks.mockClear();
  fetchTasks.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolvers.push(() => resolve([]));
      }),
  );
  vi.spyOn(statusStream, "subscribe").mockImplementation((_topic, listener) => {
    frameListener = listener;
    return () => {
      frameListener = null;
    };
  });
  schedulerPanel.open();
});

describe("scheduler panel revision gate", () => {
  it("skips re-polling when the global revision is unchanged", async () => {
    expect(fetchCount()).toBe(1);
    deliverRevision(4);
    flushPending();
    await settle();
    expect(fetchCount()).toBe(2);
    deliverRevision(4);
    flushPending();
    await settle();
    expect(fetchCount()).toBe(2);
    deliverRevision(5);
    flushPending();
    await settle();
    expect(fetchCount()).toBe(3);
  });

  it("treats a null revision as a change after reconnect", async () => {
    deliverRevision(4);
    flushPending();
    await settle();
    expect(fetchCount()).toBe(2);
    deliverRevision(null);
    flushPending();
    await settle();
    expect(fetchCount()).toBe(3);
  });

  it("does not stack polls while one is in flight", async () => {
    deliverRevision(4);
    expect(fetchCount()).toBe(2);
    deliverRevision(5);
    expect(fetchCount()).toBe(2);
    flushPending();
    await settle();
    deliverRevision(6);
    flushPending();
    await settle();
    expect(fetchCount()).toBe(3);
  });
});
