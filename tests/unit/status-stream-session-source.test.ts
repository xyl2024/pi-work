import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { getRegistry, registerSessionRuntime, unregisterSessionRuntime } from "@/lib/server/session-registry";
import { invalidateSessionListCache } from "@/lib/server/session-reader";
import { createStatusSources } from "@/lib/server/status-stream/sources";
import { onStatusChange } from "@/lib/server/status-stream/events";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type { SessionStatus } from "@/lib/shared/status-stream-types";

let root: string;
let agentDir: string;
const savedEnv = {
  agentDir: process.env.PI_CODING_AGENT_DIR,
  dataDir: process.env.PI_WORK_DATA_DIR,
};

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "status-stream-session-"));
  agentDir = path.join(root, "agent");
  mkdirSync(agentDir, { recursive: true });
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.PI_WORK_DATA_DIR = path.join(root, "data");
  delete globalThis.__piSessions;
  invalidateSessionListCache();
});

afterEach(() => {
  getRegistry().clear();
  delete globalThis.__piSessions;
  invalidateSessionListCache();
  restoreEnv("PI_CODING_AGENT_DIR", savedEnv.agentDir);
  restoreEnv("PI_WORK_DATA_DIR", savedEnv.dataDir);
  rmSync(root, { recursive: true, force: true });
});

function headerLine(id: string, cwd: string): string {
  return (
    JSON.stringify({
      type: "session",
      version: 3,
      id,
      timestamp: "2026-01-02T03:04:05.000Z",
      cwd,
    }) + "\n"
  );
}

function messageLine(id: string, text: string): string {
  return (
    JSON.stringify({
      type: "message",
      id,
      parentId: null,
      timestamp: "2026-01-02T03:04:06.000Z",
      message: { role: "user", timestamp: 1, content: [{ type: "text", text }] },
    }) + "\n"
  );
}

function writeSession(id: string, cwd: string, text: string): void {
  const dir = path.join(agentDir, "sessions", "--tmp-project--");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${id}.jsonl`), headerLine(id, cwd) + messageLine(id, text), "utf8");
}

function runtime(running: boolean): SessionRuntime {
  return { isRunning: () => running, destroy: () => {} } as unknown as SessionRuntime;
}

async function sessionSnapshot(): Promise<SessionStatus> {
  return (await createStatusSources()("session").snapshot()) as SessionStatus;
}

describe("session status source", () => {
  it("lists the running sessions with the title and cwd the index knows", async () => {
    writeSession("alpha", "/home/me/web", "Fix login redirect");
    writeSession("beta", "/home/me/api", "Idle chatter");
    registerSessionRuntime("alpha", runtime(true));
    registerSessionRuntime("beta", runtime(false));

    const status = await sessionSnapshot();

    expect(status.active).toEqual([{ id: "alpha", title: "Fix login redirect", cwd: "/home/me/web" }]);
    expect(status.sessions).toEqual([
      { id: "alpha", running: true },
      { id: "beta", running: false },
    ]);
  });

  it("falls back to the id stub when the index has no record of the session", async () => {
    registerSessionRuntime("orphan-0123456789abcdef", runtime(true));

    const status = await sessionSnapshot();

    expect(status.active).toEqual([{ id: "orphan-0123456789abcdef", title: "orphan-01234", cwd: "" }]);
  });

  it("signals a change when a session enters and leaves the registry", () => {
    const onChange = vi.fn();
    const stop = onStatusChange("session", onChange);

    registerSessionRuntime("alpha", runtime(true));
    expect(onChange).toHaveBeenCalledTimes(1);

    unregisterSessionRuntime("alpha");
    expect(onChange).toHaveBeenCalledTimes(2);

    unregisterSessionRuntime("alpha");
    expect(onChange).toHaveBeenCalledTimes(2);

    stop();
  });
});
