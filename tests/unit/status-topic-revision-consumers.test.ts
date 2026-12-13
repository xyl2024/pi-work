// @vitest-environment jsdom

import { act, createElement, useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StatusFrame, StatusTopic } from "@/lib/shared/status-stream";
import type { StatusStreamConnectionState } from "@/lib/client/status-stream";
import type { ScheduledTask } from "@/lib/shared/scheduler";

vi.mock("@/lib/client/status-stream", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/client/status-stream")>();
  return { ...original, statusStream: fakeStatusStream() };
});

vi.mock("@/lib/client/scheduler-panel", () => ({
  useSchedulerPanel: () => ({ view: { tasks: [task()], meta: null, triggering: false, selectedRunId: null } }),
  openSchedulerForm: () => {},
  removeSchedulerTask: async () => {},
  schedulerPanel: { get: () => ({ selectedTaskId: "task-1", selectedRunId: null }) },
  setSchedulerRunSelected: () => {},
  toggleSchedulerTask: async () => {},
  triggerSchedulerTaskNow: async () => false,
}));

vi.mock("@/lib/client/scheduler-io", () => ({
  fetchTaskRuns: vi.fn(async () => []),
  fetchWechatChannels: vi.fn(async () => []),
}));

import { useStatusTopicRevision } from "@/lib/client/status-stream-hooks";
import { useSubagentSessions } from "@/components/chat/subagent-sessions/useSubagentSessions";
import { SchedulerDetailPage } from "@/components/panels/scheduler/SchedulerDetailPage";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { fetchTaskRuns } from "@/lib/client/scheduler-io";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type RevisionListener = () => void;

interface FakeStatusStreamStore {
  subscribe(topic: StatusTopic, listener: RevisionListener): () => void;
  subscribeConnection(listener: RevisionListener): () => void;
  getSnapshot<T>(topic: StatusTopic): T | undefined;
  getRevision(topic: StatusTopic): number | null;
  getConnection(): StatusStreamConnectionState;
}

function fakeStatusStream(): FakeStatusStreamStore {
  const listeners = new Map<StatusTopic, Set<RevisionListener>>();
  const revisions = new Map<StatusTopic, number>();
  globalThis.__deliverFrame = (frame: StatusFrame) => {
    const topic: StatusTopic = frame.type === "cwd" ? frame.topic : frame.type;
    const current = revisions.get(topic);
    if (current !== undefined && frame.revision <= current) return;
    revisions.set(topic, frame.revision);
    for (const listener of listeners.get(topic) ?? []) listener();
  };
  return {
    subscribe(topic, listener) {
      const set = listeners.get(topic) ?? new Set();
      listeners.set(topic, set);
      set.add(listener);
      return () => set.delete(listener);
    },
    subscribeConnection() {
      return () => {};
    },
    getSnapshot() {
      return undefined;
    },
    getRevision(topic) {
      return revisions.get(topic) ?? null;
    },
    getConnection(): StatusStreamConnectionState {
      return "connecting";
    },
  };
}

function frameOf(topic: StatusTopic, revision: number): StatusFrame {
  return { type: topic, revision, status: {} } as StatusFrame;
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

declare global {
  var __deliverFrame: ((frame: StatusFrame) => void) | undefined;
}

function deliver(frame: StatusFrame): void {
  globalThis.__deliverFrame?.(frame);
}

let container: HTMLDivElement;
let root: Root;

async function mount(element: React.ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        tasks: [
          {
            taskId: "task-1",
            childSessionId: "child-1",
            subagentName: "explorer",
            description: "look around",
            status: "running",
            origin: "tool",
            createdAt: 1_000,
            startedAt: 1_000,
            finishedAt: null,
          },
        ],
        sessions: [],
      }),
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function task(): ScheduledTask {
  return {
    id: "task-1",
    name: "t",
    cron: "0 9 * * *",
    cwd: "/repo",
    prompt: "p",
    enabled: true,
    provider: "anthropic",
    modelId: "m",
    thinkingLevel: null,
    toolNames: null,
    sandboxPolicy: { mode: "workspace-write", approval: "ask" },
    maxLifetimeMs: null,
    timezone: "UTC",
    notification: null,
    source: "ui",
    createdAt: 0,
    updatedAt: 0,
    lastRunAt: null,
    nextRunAt: null,
    lastRunStatus: null,
  };
}

function subagentFetches(): number {
  return (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.filter((args: unknown[]) =>
    String(args[0]).includes("/subagents"),
  ).length;
}

function mockedFetchTaskRuns(): ReturnType<typeof vi.fn> {
  return fetchTaskRuns as unknown as ReturnType<typeof vi.fn>;
}

describe("useStatusTopicRevision", () => {
  it("starts at null and follows the store revision", async () => {
    let observed: (number | null)[] = [];
    function Probe() {
      const revision = useStatusTopicRevision("global");
      const seen = useRef<(number | null)[]>([]);
      useEffect(() => {
        seen.current = [...seen.current, revision];
        observed = seen.current;
      });
      return null;
    }
    await mount(createElement(Probe));
    await flush();
    expect(observed).toEqual([null]);
    await act(async () => {
      deliver(frameOf("global", 3));
    });
    await act(async () => {
      deliver(frameOf("global", 3));
    });
    expect(observed).toEqual([null, 3]);
    await act(async () => {
      deliver(frameOf("global", 5));
    });
    expect(observed).toEqual([null, 3, 5]);
  });
});

describe("useSubagentSessions", () => {
  it("reloads only when the session revision changes", async () => {
    function Probe() {
      const state = useSubagentSessions("parent-1", 0);
      void state;
      return null;
    }
    await mount(createElement(Probe));
    await flush();
    const afterMount = subagentFetches();
    expect(afterMount).toBeGreaterThan(0);
    await act(async () => {
      deliver(frameOf("session", 1));
    });
    await flush();
    expect(subagentFetches()).toBe(afterMount + 1);
    await act(async () => {
      deliver(frameOf("session", 1));
    });
    expect(subagentFetches()).toBe(afterMount + 1);
    await act(async () => {
      deliver(frameOf("session", 2));
    });
    await flush();
    expect(subagentFetches()).toBe(afterMount + 2);
  });
});

function SchedulerDetailProbe() {
  return createElement(
    I18nProvider,
    null,
    createElement(
      ToastProvider,
      null,
      createElement(
        ConfirmProvider,
        null,
        createElement(SchedulerDetailPage, { taskId: "task-1", onOpenSession: () => {} }),
      ),
    ),
  );
}

describe("SchedulerDetailPage", () => {
  it("reloads runs only when the global revision changes", async () => {
    await mount(createElement(SchedulerDetailProbe));
    await flush();
    const runsFetch = mockedFetchTaskRuns();
    const afterMount = runsFetch.mock.calls.length;
    expect(afterMount).toBeGreaterThan(0);
    await act(async () => {
      deliver(frameOf("global", 6));
    });
    await flush();
    expect(runsFetch.mock.calls.length).toBe(afterMount + 1);
    await act(async () => {
      deliver(frameOf("global", 6));
    });
    expect(runsFetch.mock.calls.length).toBe(afterMount + 1);
    await act(async () => {
      deliver(frameOf("global", 7));
    });
    await flush();
    expect(runsFetch.mock.calls.length).toBe(afterMount + 2);
  });
});
