import { describe, expect, it, vi } from "vitest";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { queryAgentHost, tryReadHostSessionDetail } from "@/lib/server/agent-host/query";
import { readBackgroundJobViewsForSession } from "@/lib/server/background-jobs-view";
import { readSubagentLiveState, resolveSubagentTaskStatus } from "@/lib/server/subagent-queries";
import { stopAllSubagentTasks } from "@/lib/server/subagent-stop-all";
import type {
  AgentHostBackgroundJobDetail,
  AgentHostFrame,
  AgentHostQueryAction,
  AgentHostStopAllSubagentsDetail,
  AgentHostSubagentTasksDetail,
} from "@/lib/shared/agent-host-protocol";
import type { BackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const supervisorMock = vi.hoisted(() => ({ isRunning: vi.fn(() => false), link: vi.fn() }));

vi.mock("@/lib/server/agent-host/supervisor", () => ({
  getAgentHostSupervisor: () => supervisorMock,
}));

const jobsDetail: AgentHostBackgroundJobDetail[] = [
  {
    jobId: "job-1",
    command: "pnpm test",
    cwd: "/work",
    status: "running",
    exitCode: null,
    startedAt: 1,
    endedAt: null,
    output: "half way",
    outputTruncated: false,
  },
];

const subagentDetail: AgentHostSubagentTasksDetail = {
  isStopping: true,
  tasks: [
    { taskId: "task-running", status: "running" },
    { taskId: "task-gone", status: null },
  ],
};

const stopAllDetail: AgentHostStopAllSubagentsDetail = { stopped: 2, stopping: true };

function createQueryHost(): {
  queries: { sessionId: string; action: AgentHostQueryAction }[];
  link: ReturnType<typeof createMemoryLinkPair>["mother"];
} {
  const queries: { sessionId: string; action: AgentHostQueryAction }[] = [];
  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    onStop: () => {},
    openSession: async () => {
      throw new Error("this test never opens a session");
    },
    querySessionDetail(sessionId, action) {
      queries.push({ sessionId, action });
      if (action === "background_jobs") return jobsDetail;
      if (action === "subagent_tasks") return subagentDetail;
      return stopAllDetail;
    },
  });
  pair.host.onFrame((frame: AgentHostFrame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  return { queries, link: pair.mother };
}

describe("session detail query channel", () => {
  it("asks the host for the background job details of one session", async () => {
    const { link, queries } = createQueryHost();

    await expect(queryAgentHost("session-1", "background_jobs", { link })).resolves.toEqual(jobsDetail);
    expect(queries).toEqual([{ sessionId: "session-1", action: "background_jobs" }]);
  });

  it("asks the host for the live subagent tasks of one session", async () => {
    const { link } = createQueryHost();

    await expect(queryAgentHost("session-1", "subagent_tasks", { link })).resolves.toEqual(subagentDetail);
  });

  it("gives up when the host never answers an action", async () => {
    const pair = createMemoryLinkPair();

    await expect(
      queryAgentHost("session-1", "subagent_tasks", { link: pair.mother, timeoutMs: 5 }),
    ).rejects.toThrow(/did not answer query/);
  });
});

describe("background job views through the query channel", () => {
  it("reads the host detail when the runtime lives in the host", async () => {
    const query = vi.fn(async () => jobsDetail);

    await expect(readBackgroundJobViewsForSession("session-1", { query, mode: "host" })).resolves.toEqual(
      jobsDetail,
    );
    expect(query).toHaveBeenCalledWith("session-1");
  });

  it("reads the in-process job table when the runtime lives in this process", async () => {
    const query = vi.fn();
    const jobs = {
      list: () => [
        {
          id: "job-1",
          command: "pnpm test",
          cwd: "/work",
          status: "running" as const,
          exitCode: null,
          startedAt: 1,
          endedAt: null,
          readOutputTail: () => ({ text: "half way", truncated: false }),
        },
      ],
    } as unknown as BackgroundShellJobs;

    const views = await readBackgroundJobViewsForSession("session-1", {
      jobs,
      query,
      mode: "in-process",
    });

    expect(views.map((view) => view.jobId)).toEqual(["job-1"]);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("subagent live state through the query channel", () => {
  it("takes the host's live statuses when the tasks live in the host", async () => {
    const live = await readSubagentLiveState("parent", {
      query: async () => subagentDetail,
      mode: "host",
    });

    expect(live.isStopping).toBe(true);
    expect(live.tasks.get("task-running")).toBe("running");
    expect(live.tasks.get("task-gone")).toBeNull();
  });

  it("resolves a non-terminal task from the live map and falls back to interrupted", () => {
    const running = { parentSessionId: "parent", taskId: "task-running", status: "running" as const };
    const gone = { parentSessionId: "parent", taskId: "task-gone", status: "running" as const };
    const live = new Map<string, "running" | null>([["task-running", "running"]]);

    expect(resolveSubagentTaskStatus(running, live)).toBe("running");
    expect(resolveSubagentTaskStatus(gone, live)).toBe("interrupted");
  });

  it("stops every task of a session through the host when it owns them", async () => {
    const query = vi.fn(async () => stopAllDetail);

    await expect(stopAllSubagentTasks("parent", { query, mode: "host" })).resolves.toEqual(stopAllDetail);
    expect(query).toHaveBeenCalledWith("parent");
  });
});

describe("reading session detail without forcing a host to start", () => {
  it("stays in this process when the host is not running", async () => {
    supervisorMock.isRunning.mockReturnValue(false);

    await expect(tryReadHostSessionDetail("session-1", "background_jobs")).resolves.toBeNull();
    expect(supervisorMock.link).not.toHaveBeenCalled();
  });

  it("asks the running host through its link", async () => {
    const { link, queries } = createQueryHost();
    supervisorMock.isRunning.mockReturnValue(true);
    supervisorMock.link.mockReturnValue(link);

    await expect(tryReadHostSessionDetail("session-1", "subagent_tasks")).resolves.toEqual(subagentDetail);
    expect(queries).toEqual([{ sessionId: "session-1", action: "subagent_tasks" }]);
  });

  it("treats an unanswered query as no detail instead of failing the caller", async () => {
    const pair = createMemoryLinkPair();
    supervisorMock.isRunning.mockReturnValue(true);
    supervisorMock.link.mockReturnValue(pair.mother);

    await expect(tryReadHostSessionDetail("session-1", "background_jobs", { timeoutMs: 5 })).resolves.toBeNull();
  });

  it("falls back to this process's job table when the host has nothing to report", async () => {
    const jobs = {
      list: () => [
        {
          id: "job-local",
          command: "pnpm lint",
          cwd: "/work",
          status: "exited" as const,
          exitCode: 0,
          startedAt: 1,
          endedAt: 2,
          readOutputTail: () => ({ text: "", truncated: false }),
        },
      ],
    } as unknown as BackgroundShellJobs;

    const views = await readBackgroundJobViewsForSession("session-1", {
      jobs,
      query: async () => null,
      mode: "host",
    });

    expect(views.map((view) => view.jobId)).toEqual(["job-local"]);
  });
});
