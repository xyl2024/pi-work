import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AgentSessionLike } from "@/lib/server/pi-types";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";

const root = mkdtempSync(join(tmpdir(), "pi-work-sandbox-mode-command-"));

let sidecar: typeof import("@/lib/server/session-sandbox-policy");
let AgentSessionWrapper: typeof import("@/lib/server/rpc-manager")["AgentSessionWrapper"];

const WRITE_PROJECT_ASK: SandboxPolicy = { mode: "workspace-write", approval: "ask" };
const FULL_ACCESS_NEVER: SandboxPolicy = { mode: "full-access", approval: "never" };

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
  } as unknown as AgentSessionLike;
  const wrapper = new AgentSessionWrapper(inner, source, null, policy, { background });
  const events: SessionEvent[] = [];
  wrapper.onEvent((event) => events.push(event));
  return { wrapper, events };
}

const gateRequest = (toolCallId: string, rule: string) => ({
  toolCallId,
  rule,
  command: "rm -rf build",
  what: `the dangerous-command rule "${rule}"`,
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

  it("rejects an unknown mode and leaves the current mode alone", async () => {
    const { wrapper, events } = fakeWrapper("toggling-session-2");
    await wrapper.send({ type: "set_sandbox_mode", mode: "full-access" });
    events.length = 0;

    await expect(wrapper.send({ type: "set_sandbox_mode", mode: "yolo" })).rejects.toThrow(
      /Unknown sandbox mode/,
    );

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

  it("neither approves nor denies a gate that is already waiting", async () => {
    const { wrapper } = fakeWrapper("toggling-session-4");
    const pending = wrapper.gates.runPermissionGate(gateRequest("call-1", "rm -rf"));
    let settled = false;
    void pending.then(() => {
      settled = true;
    });

    await wrapper.send({ type: "set_sandbox_mode", mode: "full-access" });
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(wrapper.snapshotPendingGates()).toHaveLength(1);

    wrapper.gates.resolvePermission("call-1", "allow_once");
    await expect(pending).resolves.toEqual({ decision: "allow" });
  });

  it("applies a transient mode without persisting it", () => {
    const { wrapper, events } = fakeWrapper("transient-session");

    wrapper.applyTransientSandboxMode("full-access");

    expect(wrapper.sandboxPolicy).toEqual({ mode: "full-access", approval: "ask" });
    expect(events).toContainEqual({
      type: "sandbox_policy_changed",
      policy: { mode: "full-access", approval: "ask" },
    });
    expect(sidecar.readSessionSandboxPolicy("transient-session")).toEqual(WRITE_PROJECT_ASK);
  });
});
