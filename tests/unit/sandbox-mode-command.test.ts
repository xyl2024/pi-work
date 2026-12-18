import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AgentSessionLike } from "@/lib/server/pi-types";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";

const root = mkdtempSync(join(tmpdir(), "pi-work-sandbox-mode-command-"));

let sidecar: typeof import("@/lib/server/session-sandbox-policy");
let AgentSessionWrapper: (typeof import("@/lib/server/rpc-manager"))["AgentSessionWrapper"];

const WRITE_PROJECT_ASK: SandboxPolicy = { mode: "workspace-write", approval: "ask" };

beforeAll(async () => {
  process.env.PI_WORK_DATA_DIR = root;
  sidecar = await import("@/lib/server/session-sandbox-policy");
  ({ AgentSessionWrapper } = await import("@/lib/server/rpc-manager"));
}, 60_000);

beforeEach(() => {
  sidecar.invalidateSessionSandboxPoliciesCache();
});

afterAll(() => {
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(root, { recursive: true, force: true });
});

function fakeWrapper(
  sessionId: string,
  source: "user" | "scheduled" | "subagent" | "h5" = "user",
  policy: SandboxPolicy = WRITE_PROJECT_ASK,
  background = false,
) {
  let activeTools = ["bash"];
  let systemPromptRebuilds = 0;
  const inner = {
    sessionId,
    sessionFile: undefined,
    isStreaming: false,
    isCompacting: false,
    systemPrompt: "",
    model: undefined,
    agent: { state: { messages: [] } },
    sessionManager: { getSessionName: () => null },
    getContextUsage: () => undefined,
    getAllTools: () => [{ name: "bash", description: "bash", parameters: {} }],
    getActiveToolNames: () => [...activeTools],
    setActiveToolsByName: (names: string[]) => {
      activeTools = names;
      systemPromptRebuilds += 1;
    },
  } as unknown as AgentSessionLike;
  const wrapper = new AgentSessionWrapper(inner, source, null, policy, { background });
  const events: SessionEvent[] = [];
  wrapper.onEvent((event) => events.push(event));
  return {
    wrapper,
    events,
    systemPromptRebuilds: () => systemPromptRebuilds,
    activeTools: () => [...activeTools],
  };
}

const gateRequest = (toolCallId: string) => ({
  toolCallId,
  kind: "escalation" as const,
  command: "make -C /opt/toolchain",
  targetMode: "full-access" as const,
  justification: "the toolchain lives outside the project",
  timeoutMs: null,
});

describe("set_sandbox_mode", () => {
  it("changes the mode, keeps the approval policy, persists it, and announces it", async () => {
    const { wrapper, events } = fakeWrapper("toggling-session-1");
    expect(wrapper.sandboxPolicy).toEqual(WRITE_PROJECT_ASK);

    await expect(wrapper.send({ type: "set_sandbox_mode", mode: "read-only" })).resolves.toEqual({
      policy: { mode: "read-only", approval: "ask" },
    });

    expect(wrapper.sandboxPolicy).toEqual({ mode: "read-only", approval: "ask" });
    expect(sidecar.readSessionSandboxPolicy("toggling-session-1")).toEqual({
      mode: "read-only",
      approval: "ask",
    });
    expect(events).toContainEqual({
      type: "sandbox_policy_changed",
      policy: { mode: "read-only", approval: "ask" },
    });
  });

  it("asks the session to rebuild its prompt so the fence follows the new mode", async () => {
    const { wrapper, systemPromptRebuilds, activeTools } = fakeWrapper("toggling-session-5");
    const before = systemPromptRebuilds();

    await wrapper.send({ type: "set_sandbox_mode", mode: "read-only" });

    expect(systemPromptRebuilds()).toBe(before + 1);
    expect(activeTools()).toEqual(["bash"]);
  });

  it("rejects an unknown mode and leaves the current mode alone", async () => {
    const { wrapper, events } = fakeWrapper("toggling-session-2");
    await wrapper.send({ type: "set_sandbox_mode", mode: "full-access" });
    events.length = 0;

    await expect(wrapper.send({ type: "set_sandbox_mode", mode: "yolo" })).rejects.toThrow(/Unknown sandbox mode/);

    expect(wrapper.sandboxPolicy.mode).toBe("full-access");
    expect(sidecar.readSessionSandboxPolicy("toggling-session-2").mode).toBe("full-access");
    expect(events.filter((e) => e.type === "sandbox_policy_changed")).toEqual([]);
  });

  it("keeps an unattended session on its configured policy and never writes the sidecar", async () => {
    const { wrapper, events } = fakeWrapper("scheduled-session-1", "scheduled", WRITE_PROJECT_ASK, true);
    expect(wrapper.sandboxPolicy).toEqual(WRITE_PROJECT_ASK);
    expect(wrapper.isBackgroundSession).toBe(true);

    await expect(wrapper.send({ type: "set_sandbox_mode", mode: "full-access" })).rejects.toThrow(
      /fixed for an unattended session/,
    );

    expect(wrapper.sandboxPolicy).toEqual(WRITE_PROJECT_ASK);
    expect(sidecar.readSessionSandboxPolicy("scheduled-session-1")).toEqual(WRITE_PROJECT_ASK);
    expect(events.filter((e) => e.type === "sandbox_policy_changed")).toEqual([]);
  });

  it("refuses an escalation outright when nobody can be asked, without waiting", async () => {
    const { wrapper, events } = fakeWrapper("scheduled-escalation-1", "scheduled", WRITE_PROJECT_ASK, true);

    const outcome = await wrapper.gates.runPermissionGate({
      ...gateRequest("call-esc"),
      targetMode: "full-access",
      justification: "needs a toolchain outside the project",
    });

    expect(outcome.decision).toBe("deny");
    const reason = outcome.decision === "deny" ? outcome.reason : "";
    expect(reason).toContain("nobody can approve");
    expect(reason).toContain("full-access");
    expect(reason).not.toContain("Denied by user");
    expect(events.filter((event) => event.type === "permission_request")).toEqual([]);
    expect(wrapper.snapshotPendingGates()).toEqual([]);
  });

  it("asks nothing at all in an unattended session whose approval is never", async () => {
    const { wrapper, events } = fakeWrapper(
      "scheduled-never-1",
      "scheduled",
      { mode: "workspace-write", approval: "never" },
      true,
    );

    const outcome = await wrapper.gates.runPermissionGate({
      ...gateRequest("call-esc"),
      targetMode: "full-access",
      justification: "needs a toolchain outside the project",
    });

    expect(outcome.decision).toBe("deny");
    const reason = outcome.decision === "deny" ? outcome.reason : "";
    expect(reason).toContain("never asks");
    expect(events.filter((event) => event.type === "permission_request")).toEqual([]);
    expect(wrapper.snapshotPendingGates()).toEqual([]);
  });

  it("still asks in an attended session that is allowed to ask", async () => {
    const { wrapper, events } = fakeWrapper("attended-1");

    const pending = wrapper.gates.runPermissionGate({
      ...gateRequest("call-esc"),
      targetMode: "full-access",
      justification: "needs a toolchain outside the project",
    });

    expect(events.filter((event) => event.type === "permission_request")).toHaveLength(1);
    wrapper.gates.resolvePermission("call-esc", "allowed_once");
    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
  });

  it("neither approves nor denies a gate that is already waiting", async () => {
    const { wrapper } = fakeWrapper("toggling-session-4");
    const pending = wrapper.gates.runPermissionGate(gateRequest("call-1"));
    let settled = false;
    void pending.then(() => {
      settled = true;
    });

    await wrapper.send({ type: "set_sandbox_mode", mode: "full-access" });
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(wrapper.snapshotPendingGates()).toHaveLength(1);

    wrapper.gates.resolvePermission("call-1", "allowed_once");
    await expect(pending).resolves.toEqual({ decision: "allow", scope: "once" });
  });
});
