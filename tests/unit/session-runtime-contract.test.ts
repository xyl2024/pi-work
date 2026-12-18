import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { createFakeAgentSession } from "./support/fake-agent-session";
import {
  runSessionRuntimeContractTests,
  type SessionRuntimeProbe,
  type SessionRuntimeProbeOptions,
} from "./support/session-runtime-contract";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-session-runtime-"));
  process.env.PI_WORK_DATA_DIR = dir;
});

afterAll(() => {
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(dir, { recursive: true, force: true });
});

function inProcessRuntime(options?: SessionRuntimeProbeOptions): SessionRuntimeProbe {
  const fake = createFakeAgentSession(options);
  const wrapper = new AgentSessionWrapper(fake.inner, "user", dir);
  wrapper.start();
  return {
    runtime: wrapper,
    push: (event) => fake.push(event),
    setContextUsage: (usage) => fake.setContextUsage(usage),
    actions: () => fake.actions(),
    activeToolNames: () => fake.activeToolNames(),
    openPermissionGate: (request) => wrapper.gates.runPermissionGate(request),
    askQuestion: (toolCallId, questions) => wrapper.postQuestions(toolCallId, questions),
  };
}

runSessionRuntimeContractTests("in-process", inProcessRuntime);
