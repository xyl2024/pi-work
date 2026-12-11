import { describe, expect, it } from "vitest";

import {
  cwdTopic,
  decodeStatusFrame,
  parseStatusTopic,
  parseStatusTopics,
  statusFrame,
  statusTopicsQuery,
  statusTopicsOfUrl,
  type StatusFrame,
  type StatusTopic,
} from "@/lib/shared/status-stream";
import type { CwdStatus, GlobalStatus } from "@/lib/shared/status-stream-types";

const GLOBAL_STATUS: GlobalStatus = {
  scheduler: { running: 1, finished: [{ status: "success", endedAt: 5 }] },
  today: { tokens: 0, cost: 0 },
  channels: {
    connected: 1,
    live: [
      {
        id: "channel-1",
        monitorRunning: true,
        workspaceAvailable: null,
        health: null,
        activity: [{ ts: "2024-01-01T10:00:00.000Z", kind: "message_received" }],
      },
    ],
  },
};
const CWD_STATUS: CwdStatus = {
  git: { branch: "main", changedFiles: 2, additions: 3, deletions: 4 },
  jobs: {},
};

describe("status topics", () => {
  it("builds a cwd topic from a path", () => {
    expect(cwdTopic("/home/xyl/p")).toBe("cwd:/home/xyl/p");
  });

  it("accepts the three topic shapes", () => {
    expect(parseStatusTopic("global")).toBe("global");
    expect(parseStatusTopic("session")).toBe("session");
    expect(parseStatusTopic("cwd:/home/xyl/p")).toBe("cwd:/home/xyl/p");
  });

  it("rejects unknown, empty and prefix-only topics", () => {
    expect(parseStatusTopic("globals")).toBeNull();
    expect(parseStatusTopic("")).toBeNull();
    expect(parseStatusTopic("cwd:")).toBeNull();
    expect(parseStatusTopic("CWD:/x")).toBeNull();
  });

  it("writes every topic as its own query parameter", () => {
    expect(statusTopicsQuery(["global", "session"])).toBe("topics=global&topics=session");
    expect(statusTopicsQuery(["cwd:/home/xyl/p"])).toBe("topics=cwd%3A%2Fhome%2Fxyl%2Fp");
  });

  it("puts a topic list into a stable order regardless of subscription order", () => {
    expect(statusTopicsQuery(["cwd:/b", "session", "cwd:/a", "global"])).toBe(
      statusTopicsQuery(["global", "session", "cwd:/a", "cwd:/b"]),
    );
  });

  it("decodes repeated topic parameters and drops duplicates and unknown entries", () => {
    expect(parseStatusTopics(["global", "cwd%3A%2Fw", "global", "nope", ""])).toEqual(["global", "cwd:/w"]);
    expect(parseStatusTopics([])).toEqual([]);
  });

  it("round-trips a topic list through the connection query", () => {
    const topics = ["global", "session", cwdTopic("/home/xyl/p")] as const;
    const url = `http://localhost/api/status/events?${statusTopicsQuery(topics)}`;

    expect(statusTopicsOfUrl(url)).toEqual([...topics]);
  });

  it.each([
    ["a comma", cwdTopic("/work/a,b")],
    ["a space", cwdTopic("/work/a b")],
    ["a non-ascii path", cwdTopic("/work/中文目录")],
    ["a trailing slash", cwdTopic("/work/a/")],
    ["a percent sign", cwdTopic("/work/100%done")],
    ["an ampersand", cwdTopic("/work/a&b")],
  ])("keeps a cwd containing %s intact across the connection query", (_label, topic: StatusTopic) => {
    const url = `http://localhost/api/status/events?${statusTopicsQuery(["global", topic])}`;

    expect(statusTopicsOfUrl(url)).toEqual(["global", topic]);
  });

  it("drops a value whose percent encoding is broken", () => {
    expect(parseStatusTopics(["global", "cwd:%ZZ"])).toEqual(["global"]);
  });

  it("keeps topics apart even when a proxy re-encodes the separators", () => {
    const url = "http://localhost/api/status/events?topics=global%2Csession";

    expect(statusTopicsOfUrl(url)).toEqual([]);
  });

  it("ignores the query parts that come before and after the topics value", () => {
    expect(statusTopicsOfUrl("http://localhost/api/status/events?token=a&topics=global&x=1")).toEqual(["global"]);
    expect(statusTopicsOfUrl("http://localhost/api/status/events")).toEqual([]);
  });
});

describe("status frames", () => {
  it("tags a snapshot with the topic it belongs to", () => {
    expect(statusFrame("global", 3, GLOBAL_STATUS)).toEqual({ type: "global", revision: 3, status: GLOBAL_STATUS });
    expect(statusFrame("cwd:/w", 1, CWD_STATUS)).toEqual({
      type: "cwd",
      topic: "cwd:/w",
      revision: 1,
      status: CWD_STATUS,
    });
  });

  it("decodes every frame shape it can produce", () => {
    const frames: StatusFrame[] = [
      statusFrame("global", 1, GLOBAL_STATUS),
      statusFrame("session", 2, { sessions: [], active: [] }),
      statusFrame("cwd:/w", 3, CWD_STATUS),
    ];

    expect(frames.map(decodeStatusFrame)).toEqual(frames);
  });

  it("silently drops frames it does not understand", () => {
    expect(decodeStatusFrame(null)).toBeNull();
    expect(decodeStatusFrame("global")).toBeNull();
    expect(decodeStatusFrame({ type: "unknown", revision: 1, status: {} })).toBeNull();
    expect(decodeStatusFrame({ type: "global", revision: 1 })).toBeNull();
    expect(decodeStatusFrame({ type: "global", status: {} })).toBeNull();
    expect(decodeStatusFrame({ type: "global", revision: -1, status: {} })).toBeNull();
    expect(decodeStatusFrame({ type: "global", revision: 1.5, status: {} })).toBeNull();
    expect(decodeStatusFrame({ type: "global", revision: "1", status: {} })).toBeNull();
    expect(decodeStatusFrame({ type: "cwd", revision: 1, status: {} })).toBeNull();
  });
});
