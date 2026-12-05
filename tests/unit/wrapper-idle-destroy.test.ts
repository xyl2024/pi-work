import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { SESSION_IDLE_DESTROY_MS, delegateSessionIdleToHost } from "@/lib/server/session-idle-ownership";
import { createFakeAgentSession } from "./support/fake-agent-session";

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "pi-work-wrapper-idle-"));
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  globalThis.__piSessionIdleDestroyOwner = undefined;
  rmSync(dataDir, { recursive: true, force: true });
});

function startWrapper(): AgentSessionWrapper {
  const fake = createFakeAgentSession();
  const wrapper = new AgentSessionWrapper(fake.inner, "user", dataDir);
  wrapper.start();
  return wrapper;
}

describe("session idle destroy", () => {
  it("destroys an idle session when this process owns the idle window", () => {
    const wrapper = startWrapper();
    vi.advanceTimersByTime(SESSION_IDLE_DESTROY_MS + 1);
    expect(wrapper.isAlive()).toBe(false);
  });

  it("keeps a session alive when the idle window belongs to the agent host", () => {
    delegateSessionIdleToHost();
    const wrapper = startWrapper();
    vi.advanceTimersByTime(SESSION_IDLE_DESTROY_MS + 1);
    expect(wrapper.isAlive()).toBe(true);
    wrapper.destroy();
  });
});
