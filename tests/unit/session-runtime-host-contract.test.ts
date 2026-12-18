import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { createAgentHostRuntime } from "@/lib/server/agent-host/runtime";
import { createFakeAgentSession } from "./support/fake-agent-session";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";
import {
  runSessionRuntimeContractTests,
  type SessionRuntimeProbe,
  type SessionRuntimeProbeOptions,
} from "./support/session-runtime-contract";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-agent-host-runtime-"));
  process.env.PI_WORK_DATA_DIR = dir;
});

afterAll(() => {
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(dir, { recursive: true, force: true });
});

async function hostRuntimeProbe(options?: SessionRuntimeProbeOptions): Promise<SessionRuntimeProbe> {
  const fake = createFakeAgentSession(options);
  const wrapper = new AgentSessionWrapper(fake.inner, "user", dir);
  wrapper.start();

  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    openSession: async () => ({ runtime: wrapper }),
    onStop: () => {},
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });

  const runtime = createAgentHostRuntime({
    link: pair.mother,
    request: {
      sessionId: "session-1",
      sessionFile: fake.inner.sessionFile ?? null,
      cwd: dir,
      source: "user",
    },
  });
  await runtime.ready();
  return {
    runtime,
    push: (event) => fake.push(event),
    setContextUsage: (usage) => fake.setContextUsage(usage),
    actions: () => fake.actions(),
    activeToolNames: () => fake.activeToolNames(),
    openPermissionGate: (request) => wrapper.gates.runPermissionGate(request),
    askQuestion: (toolCallId, questions) => wrapper.postQuestions(toolCallId, questions),
  };
}

runSessionRuntimeContractTests("cross-process", hostRuntimeProbe);
