import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { readSessionSandboxPolicy } from "@/lib/server/session-sandbox-policy";
import type { PermissionGateRequest } from "@/lib/server/interaction-gates";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import { createFakeAgentSession } from "./support/fake-agent-session";

const SESSION_ID = "session-level-escalation";
const ASK: SandboxPolicy = { mode: "workspace-write", approval: "ask" };

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pi-work-session-escalation-"));
  process.env.PI_WORK_DATA_DIR = root;
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  delete process.env.PI_WORK_DATA_DIR;
});

function startWrapper(policy: SandboxPolicy = ASK, sessionId: string = SESSION_ID) {
  const fake = createFakeAgentSession({ sessionId });
  const wrapper = new AgentSessionWrapper(fake.inner, "user", root, policy);
  const events: SessionEvent[] = [];
  wrapper.onEvent((event) => events.push(event));
  return { wrapper, events, fake };
}

const escalation = (over: Partial<PermissionGateRequest> = {}): PermissionGateRequest => ({
  toolCallId: "call-1",
  kind: "escalation",
  command: "make -C /opt/toolchain",
  deniedSubject: "escalation to full-access mode",
  targetMode: "full-access",
  justification: "the toolchain lives outside the project",
  ...over,
});

describe("an approval that covers the whole session", () => {
  it("records the requested mode in the session policy and tells the interface", async () => {
    const { wrapper, events } = startWrapper();
    const pending = wrapper.gates.runPermissionGate(escalation());

    expect(wrapper.gates.resolvePermission("call-1", "allowed_session")).toBe(true);

    await expect(pending).resolves.toEqual({ decision: "allow", scope: "session" });
    expect(wrapper.sandboxPolicy).toEqual({ mode: "full-access", approval: "ask" });
    expect(readSessionSandboxPolicy(SESSION_ID)).toEqual({ mode: "full-access", approval: "ask" });
    expect(events).toEqual([
      {
        type: "permission_request",
        toolCallId: "call-1",
        command: "make -C /opt/toolchain",
        targetMode: "full-access",
        justification: "the toolchain lives outside the project",
      },
      { type: "sandbox_policy_changed", policy: { mode: "full-access", approval: "ask" } },
    ]);
  });

  it("writes the mode the call asked for, leaving the approval policy alone", async () => {
    const { wrapper, events } = startWrapper({ mode: "read-only", approval: "ask" });
    const pending = wrapper.gates.runPermissionGate(escalation({ targetMode: "workspace-write" }));

    wrapper.gates.resolvePermission("call-1", "allowed_session");

    await pending;
    expect(readSessionSandboxPolicy(SESSION_ID)).toEqual({
      mode: "workspace-write",
      approval: "ask",
    });
    expect(events.at(-1)).toEqual({
      type: "sandbox_policy_changed",
      policy: { mode: "workspace-write", approval: "ask" },
    });
  });
});

describe("the other two answers leave the session alone", () => {
  it("keeps today's behaviour for allowing this call only", async () => {
    const { wrapper, events } = startWrapper();
    const pending = wrapper.gates.runPermissionGate(escalation());

    wrapper.gates.resolvePermission("call-1", "allowed_once");

    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
    expect(wrapper.sandboxPolicy).toEqual(ASK);
    expect(readSessionSandboxPolicy(SESSION_ID)).toEqual(ASK);
    expect(events.map((event) => event.type)).toEqual(["permission_request"]);
  });

  it("keeps today's behaviour for a rejection", async () => {
    const { wrapper, events } = startWrapper();
    const pending = wrapper.gates.runPermissionGate(escalation());

    wrapper.gates.resolvePermission("call-1", "rejected");

    await expect(pending).resolves.toMatchObject({ decision: "deny" });
    expect(wrapper.sandboxPolicy).toEqual(ASK);
    expect(readSessionSandboxPolicy(SESSION_ID)).toEqual(ASK);
    expect(events.map((event) => event.type)).toEqual(["permission_request"]);
  });

  it("never reaches the session policy in a session that never asks", async () => {
    const { wrapper, events } = startWrapper({ mode: "workspace-write", approval: "never" });

    const outcome = await wrapper.gates.runPermissionGate(escalation());
    wrapper.gates.resolvePermission("call-1", "allowed_session");

    expect(outcome.decision).toBe("deny");
    expect(wrapper.sandboxPolicy).toEqual({ mode: "workspace-write", approval: "never" });
    expect(readSessionSandboxPolicy(SESSION_ID)).toEqual(ASK);
    expect(events).toEqual([]);
  });
});

describe("the system prompt follows the switch", () => {
  it("asks the session to rebuild its prompt with the same tools when an approval widens the mode", async () => {
    const { wrapper, fake } = startWrapper();
    const before = fake.systemPromptRebuilds();
    const tools = fake.activeToolNames();

    const pending = wrapper.gates.runPermissionGate(escalation());
    wrapper.gates.resolvePermission("call-1", "allowed_session");
    await pending;

    expect(fake.systemPromptRebuilds()).toBe(before + 1);
    expect(fake.activeToolNames()).toEqual(tools);
  });

  it("gets the call through without promising a session mode it could not record", async () => {
    const { wrapper, events } = startWrapper(ASK, "a session id with spaces");

    const pending = wrapper.gates.runPermissionGate(escalation());
    wrapper.gates.resolvePermission("call-1", "allowed_session");

    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
    expect(wrapper.sandboxPolicy).toEqual(ASK);
    expect(events.map((event) => event.type)).toEqual(["permission_request"]);
  });
});
