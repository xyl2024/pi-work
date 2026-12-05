import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { adoptHostedRuntime } from "@/lib/server/agent-host/recovery";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { getRegistry, getRpcSession } from "@/lib/server/session-registry";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import { createMemoryLinkPair, type AgentHostLinkPair } from "./support/agent-host-memory-link";
import { createFakeAgentSession } from "./support/fake-agent-session";

const SESSION_ID = "session-1";

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "pi-work-hosted-session-"));
});

afterEach(() => {
  getRegistry().clear();
  rmSync(dataDir, { recursive: true, force: true });
});

interface Harness {
  pair: AgentHostLinkPair;
  hosted: AgentSessionWrapper[];
  opens: number;
  close(): void;
}

function createHarness(): Harness {
  const pair = createMemoryLinkPair();
  const harness: Harness = {
    pair,
    hosted: [],
    opens: 0,
    close: () => {
      for (const wrapper of harness.hosted) wrapper.destroy();
      pair.close();
    },
  };
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    onStop: () => {},
    openSession: async () => {
      harness.opens += 1;
      const fake = createFakeAgentSession();
      const wrapper = new AgentSessionWrapper(fake.inner, "user", dataDir);
      wrapper.start();
      harness.hosted.push(wrapper);
      return { runtime: wrapper };
    },
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  return harness;
}

function openProxy(harness: Harness): SessionRuntime & { ready(): Promise<unknown> } {
  const runtime = createAgentHostRuntime({
    link: harness.pair.mother,
    request: {
      sessionId: SESSION_ID,
      sessionFile: join(dataDir, "session-1.jsonl"),
      cwd: dataDir,
      source: "user",
    },
  });
  adoptHostedRuntime(SESSION_ID, runtime);
  return runtime;
}

describe("a hosted session the agent host no longer holds", () => {
  it("drops its proxy instead of keeping a runtime that answers nothing", async () => {
    const harness = createHarness();
    const runtime = openProxy(harness);
    await runtime.ready();
    expect(getRpcSession(SESSION_ID)).toBe(runtime);

    harness.hosted[0].destroy();

    await expect(runtime.send({ type: "get_state" })).rejects.toThrow(/No such session/);
    expect(runtime.isAlive()).toBe(false);
    expect(getRpcSession(SESSION_ID)).toBeUndefined();
    harness.close();
  });

  it("lets the next attempt open the session again", async () => {
    const harness = createHarness();
    const first = openProxy(harness);
    await first.ready();
    harness.hosted[0].destroy();
    await expect(first.send({ type: "get_state" })).rejects.toThrow(/No such session/);

    const second = openProxy(harness);
    await second.ready();

    expect(harness.opens).toBe(2);
    expect(getRpcSession(SESSION_ID)).toBe(second);
    expect(await second.send({ type: "get_state" })).toMatchObject({ sessionId: SESSION_ID });
    harness.close();
  });
});
