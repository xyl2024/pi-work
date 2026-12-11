import { describe, expect, it } from "vitest";
import { runningSessionsPayload, runningSessionsSnapshot } from "@/lib/shared/running-sessions";
import type { SessionInfo } from "@/lib/shared/types";

function session(id: string, patch: Partial<SessionInfo> = {}): SessionInfo {
  return {
    path: `/tmp/${id}.jsonl`,
    id,
    cwd: "/home/me/project",
    created: "2026-01-01T00:00:00.000Z",
    modified: "2026-01-01T00:00:00.000Z",
    messageCount: 2,
    firstMessage: "",
    running: false,
    ...patch,
  };
}

describe("runningSessionsPayload", () => {
  it("lists only the running sessions, with their display title and cwd", () => {
    const payload = runningSessionsPayload(
      [
        { id: "alpha", running: true },
        { id: "beta", running: false },
      ],
      [
        session("alpha", { name: "Fix login redirect", cwd: "/home/me/web" }),
        session("beta", { name: "Idle chatter" }),
      ],
    );

    expect(payload.active).toEqual([
      { id: "alpha", title: "Fix login redirect", cwd: "/home/me/web" },
    ]);
  });

  it("keeps every registry entry in sessions so stale running flags can be corrected", () => {
    const payload = runningSessionsPayload(
      [
        { id: "alpha", running: true },
        { id: "beta", running: false },
      ],
      [session("alpha", { name: "A" }), session("beta", { name: "B" })],
    );

    expect(payload.sessions).toEqual([
      { id: "alpha", running: true },
      { id: "beta", running: false },
    ]);
  });

  it("falls back to the first message, then to a short id stub for untitled sessions", () => {
    const payload = runningSessionsPayload(
      [{ id: "gamma", running: true }, { id: "delta-0123456789abcdef", running: true }],
      [session("gamma", { firstMessage: "  write the spec  " })],
    );

    expect(payload.active.map((row) => row.title)).toEqual([
      "write the spec",
      "delta-012345",
    ]);
    expect(payload.active[1].cwd).toBe("");
  });
});

describe("runningSessionsSnapshot", () => {
  it("stays empty until the session topic delivers its first frame", () => {
    const snapshot = runningSessionsSnapshot(undefined);

    expect(snapshot.active).toEqual([]);
    expect(snapshot.count).toBe(0);
    expect(snapshot.byId.size).toBe(0);
  });

  it("turns the payload into the running flags and rows consumers read", () => {
    const payload = runningSessionsPayload(
      [
        { id: "alpha", running: true },
        { id: "beta", running: false },
      ],
      [session("alpha", { name: "Fix login redirect", cwd: "/home/me/web" })],
    );

    const snapshot = runningSessionsSnapshot(payload);

    expect(snapshot.byId.get("alpha")).toBe(true);
    expect(snapshot.byId.get("beta")).toBe(false);
    expect(snapshot.count).toBe(1);
    expect(snapshot.active).toEqual([
      { id: "alpha", title: "Fix login redirect", cwd: "/home/me/web" },
    ]);
  });
});
