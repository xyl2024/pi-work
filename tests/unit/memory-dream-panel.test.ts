import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/client/memory-io", () => ({
  MemoryDisabledError: class MemoryDisabledError extends Error {},
  MemoryConflictError: class MemoryConflictError extends Error {},
  MemoryDreamBusyError: class MemoryDreamBusyError extends Error {
    runningSince: number | null;
    constructor(runningSince: number | null) {
      super("busy");
      this.runningSince = runningSince;
    }
  },
  fetchMemoryNotes: vi.fn(),
  fetchMemoryNote: vi.fn(),
  fetchMemoryDreams: vi.fn(),
  fetchMemoryDreamRun: vi.fn(),
  startMemoryDream: vi.fn(),
  saveMemoryNote: vi.fn(),
  createMemoryNote: vi.fn(),
  deleteMemoryNote: vi.fn(),
}));

import {
  fetchMemoryDreamRun,
  fetchMemoryDreams,
  fetchMemoryNotes,
  MemoryDreamBusyError,
  startMemoryDream as startMemoryDreamRequest,
} from "@/lib/client/memory-io";
import {
  loadMemoryDreams,
  memoryPanel,
  retryMemoryDreams,
  startMemoryDream,
  toggleMemoryDreamRun,
} from "@/lib/client/memory-panel";
import type { MemoryDreamRun, MemoryDreamsResponse } from "@/lib/shared/memory-dream";

const RUN: MemoryDreamRun = {
  id: "run-1",
  startedAt: Date.parse("2026-12-30T10:00:00.000Z"),
  endedAt: Date.parse("2026-12-30T10:04:00.000Z"),
  status: "success",
  sessionId: "session-9",
  recordPath: "/data/memory/dreams/run-1.md",
  error: null,
  durationMs: 240_000,
  tokens: 1200,
  touched: 2,
};

function dreams(overrides: Partial<MemoryDreamsResponse> = {}): MemoryDreamsResponse {
  return { running: null, last: RUN, next: null, runs: [RUN], ...overrides };
}

function emptyListing() {
  return { notes: [], archived: [], digest: { lines: [], omitted: 0 }, diagnostics: [] };
}

beforeEach(() => {
  vi.mocked(fetchMemoryNotes).mockReset();
  vi.mocked(fetchMemoryDreams).mockReset();
  vi.mocked(fetchMemoryDreamRun).mockReset();
  vi.mocked(startMemoryDreamRequest).mockReset();
  vi.mocked(fetchMemoryNotes).mockResolvedValue(emptyListing());
  vi.mocked(fetchMemoryDreams).mockResolvedValue(dreams());
  vi.mocked(fetchMemoryDreamRun).mockResolvedValue({
    run: RUN,
    text: "# Memory dream run-1",
    record: {
      runId: "run-1",
      changes: [
        { action: "revise", file: "bottleneck.md", reason: "记录里写的是 16G", sources: ["s1:e1"] },
      ],
      skipped: [{ file: "other.md", reason: "the note changed on disk while dreaming" }],
      notDone: [{ action: "merge", reason: "没有重复笔记" }],
    },
  });
  vi.mocked(startMemoryDreamRequest).mockResolvedValue({ started: true, runId: "run-2", runningSince: 1 });
  memoryPanel.release();
});

afterEach(() => {
  memoryPanel.release();
});

async function openView(): Promise<void> {
  memoryPanel.open();
  await vi.waitFor(() => expect(memoryPanel.get().loaded).toBe(true));
}

describe("memory dreaming in the main view", () => {
  it("shows the last dream and its history once the view is open", async () => {
    await openView();
    loadMemoryDreams();

    await vi.waitFor(() => expect(memoryPanel.get().dreams).not.toBeNull());

    const state = memoryPanel.get();
    expect(fetchMemoryDreams).toHaveBeenCalled();
    expect(state.dreams?.last?.id).toBe("run-1");
    expect(state.dreams?.runs).toHaveLength(1);
    expect(state.dreamsError).toBeNull();
  });

  it("does not start a second dream while one is running", async () => {
    vi.mocked(fetchMemoryDreams).mockResolvedValue(
      dreams({ running: { runId: "run-1", startedAt: Date.parse("2026-12-30T10:00:00.000Z") }, last: null }),
    );
    await openView();
    await vi.waitFor(() => expect(memoryPanel.get().dreams?.running).not.toBeNull());

    await startMemoryDream();

    expect(startMemoryDreamRequest).not.toHaveBeenCalled();
  });

  it("starts a dream and then shows it running", async () => {
    await openView();
    loadMemoryDreams();
    await vi.waitFor(() => expect(memoryPanel.get().dreams).not.toBeNull());
    vi.mocked(fetchMemoryDreams).mockResolvedValue(
      dreams({ running: { runId: "run-2", startedAt: Date.parse("2026-12-30T11:00:00.000Z") }, last: RUN }),
    );

    await startMemoryDream();

    expect(startMemoryDreamRequest).toHaveBeenCalledTimes(1);
    expect(memoryPanel.get().startingDream).toBe(false);
    expect(memoryPanel.get().dreams?.running?.runId).toBe("run-2");
  });

  it("treats a busy answer as 'already running' instead of an error", async () => {
    await openView();
    loadMemoryDreams();
    await vi.waitFor(() => expect(memoryPanel.get().dreams).not.toBeNull());
    vi.mocked(startMemoryDreamRequest).mockRejectedValue(new MemoryDreamBusyError(1000));

    await startMemoryDream();

    expect(memoryPanel.get().dreamsError).toBeNull();
    expect(memoryPanel.get().startingDream).toBe(false);
  });

  it("stops asking after a failed load and only retries on demand", async () => {
    vi.mocked(fetchMemoryDreams).mockRejectedValue(new Error("network down"));
    await openView();
    await vi.waitFor(() => expect(memoryPanel.get().dreamsError).not.toBeNull());
    loadMemoryDreams();
    loadMemoryDreams();
    await Promise.resolve();

    expect(fetchMemoryDreams).toHaveBeenCalledTimes(1);
    expect(memoryPanel.get().dreams).toBeNull();

    vi.mocked(fetchMemoryDreams).mockResolvedValue(dreams());
    retryMemoryDreams();
    await vi.waitFor(() => expect(memoryPanel.get().dreams).not.toBeNull());

    expect(fetchMemoryDreams).toHaveBeenCalledTimes(2);
    expect(memoryPanel.get().dreamsError).toBeNull();
  });

  it("opens one dream record and closes it again", async () => {
    await openView();
    loadMemoryDreams();
    await vi.waitFor(() => expect(memoryPanel.get().dreams).not.toBeNull());

    toggleMemoryDreamRun("run-1");
    await vi.waitFor(() => expect(memoryPanel.get().dreamRecord).not.toBeNull());

    expect(memoryPanel.get().openDreamRunId).toBe("run-1");
    expect(memoryPanel.get().dreamRecord?.record?.changes.map((change) => change.file)).toEqual([
      "bottleneck.md",
    ]);
    expect(memoryPanel.get().dreamRecord?.record?.skipped).toHaveLength(1);

    toggleMemoryDreamRun("run-1");

    expect(memoryPanel.get().openDreamRunId).toBeNull();
    expect(memoryPanel.get().dreamRecord).toBeNull();
  });
});
