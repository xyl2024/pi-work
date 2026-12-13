// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import type { StatusFrame, StatusTopic } from "@/lib/shared/status-stream";
import type { StatusStreamHandlers, StatusStreamTransport } from "@/lib/client/status-stream";
import { cwdTopic } from "@/lib/shared/status-stream";
import type { GitWorkingSummary } from "@/lib/shared/git-summary";

interface FakeConnection {
  handlers: { onFrame(frame: StatusFrame): void; onConnection(state: "live"): void };
}

interface StreamFake {
  frame(frame: StatusFrame): void;
}

vi.mock("@/lib/client/status-stream", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/client/status-stream")>();
  const connections: FakeConnection[] = [];
  const transport: StatusStreamTransport = {
    open(_topics: readonly StatusTopic[], h: StatusStreamHandlers) {
      connections.push({ handlers: h });
      return () => {};
    },
  };
  const fake: StreamFake = {
    frame(frame) {
      const connection = connections[connections.length - 1];
      if (!connection) throw new Error("no connection");
      connection.handlers.onFrame(frame);
    },
  };
  (globalThis as { __statusStreamFake?: StreamFake }).__statusStreamFake = fake;
  return { ...actual, statusStream: actual.createStatusStreamStore(transport) };
});

const SUMMARY_A: GitWorkingSummary = { branch: "main", changedFiles: 1, additions: 2, deletions: 0 };
const SUMMARY_B: GitWorkingSummary = { branch: "main", changedFiles: 2, additions: 2, deletions: 0 };

function gitResponse(branch: string | null): import("@/lib/shared/git-diff-types").GitStatusResponse {
  return { repoRoot: branch === null ? null : "/repo", cwdRelToRepo: "", branch, files: [] };
}

function cwdFrame(git: GitWorkingSummary, revision: number): StatusFrame {
  const topic = cwdTopic("/repo");
  return { type: "cwd", topic, revision, status: { git, jobs: {} } };
}

async function freshStore(): Promise<typeof import("@/lib/client/git-status-store")> {
  vi.resetModules();
  return import("@/lib/client/git-status-store");
}

describe("git status store", () => {
  it("refetches and stores the entry when the git summary signal changes", async () => {
    const store = await freshStore();
    const loader = vi.fn(async () => gitResponse("main"));
    store.startTracking("/repo", loader);
    await new Promise((r) => setTimeout(r, 0));
    expect(loader).toHaveBeenCalledTimes(1);
    expect(store.gitStatusState().entriesByCwd.get("/repo")).toMatchObject({ branch: "main" });

    const fake = (globalThis as { __statusStreamFake?: StreamFake }).__statusStreamFake;
    expect(fake).toBeDefined();

    fake!.frame(cwdFrame(SUMMARY_A, 1));
    await new Promise((r) => setTimeout(r, 0));
    expect(loader).toHaveBeenCalledTimes(2);

    fake!.frame(cwdFrame(SUMMARY_B, 2));
    await new Promise((r) => setTimeout(r, 0));
    expect(loader).toHaveBeenCalledTimes(3);

    store.stopTracking();
  });

  it("does not refetch when only background jobs change in the same frame", async () => {
    const store = await freshStore();
    const loader = vi.fn(async () => gitResponse("main"));
    store.startTracking("/repo", loader);

    const fake = (globalThis as { __statusStreamFake?: StreamFake }).__statusStreamFake!;
    fake.frame(cwdFrame(SUMMARY_A, 1));
    await new Promise((r) => setTimeout(r, 0));
    expect(loader).toHaveBeenCalledTimes(2);

    fake.frame({
      type: "cwd",
      topic: cwdTopic("/repo"),
      revision: 2,
      status: { git: SUMMARY_A, jobs: { default: [] } },
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(loader).toHaveBeenCalledTimes(2);

    store.stopTracking();
  });
});
