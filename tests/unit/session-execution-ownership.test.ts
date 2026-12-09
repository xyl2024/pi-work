import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AgentSessionLike } from "@/lib/server/pi-types";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { ExecutionOwnership } from "@/lib/shared/session-runtime";

const root = mkdtempSync(join(tmpdir(), "pi-work-execution-ownership-"));

let sidecarTools: typeof import("@/lib/server/session-tools-config");
let sidecarSandbox: typeof import("@/lib/server/session-sandbox-policy");
let AgentSessionWrapper: typeof import("@/lib/server/rpc-manager")["AgentSessionWrapper"];

const CHANNEL_POLICY: SandboxPolicy = { mode: "workspace-write", approval: "never" };
const ATTENDED_POLICY: SandboxPolicy = { mode: "workspace-write", approval: "ask" };

beforeAll(async () => {
  process.env.PI_WORK_DATA_DIR = root;
  sidecarTools = await import("@/lib/server/session-tools-config");
  sidecarSandbox = await import("@/lib/server/session-sandbox-policy");
  ({ AgentSessionWrapper } = await import("@/lib/server/rpc-manager"));
}, 60_000);

beforeEach(() => {
  sidecarSandbox.invalidateSessionSandboxPoliciesCache();
});

afterAll(() => {
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(root, { recursive: true, force: true });
});

function toolSidecarPath(sessionId: string): string {
  return join(root, "session-tools", `${sessionId}.json`);
}

function sandboxSidecarPath(sessionId: string): string {
  return join(root, "session-permission-mode", `${sessionId}.json`);
}

const TOOLS = [
  { name: "bash", description: "shell", exposure: "session" },
  { name: "read", description: "read files", exposure: "session" },
] as unknown as ReturnType<AgentSessionLike["getAllTools"]>;

function wrapperOn(
  sessionId: string,
  executionOwnership: ExecutionOwnership,
  policy: SandboxPolicy = CHANNEL_POLICY,
) {
  let activeTools = ["read"];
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
    getAllTools: () => TOOLS,
    getActiveToolNames: () => [...activeTools],
    setActiveToolsByName: (names: string[]) => {
      activeTools = names;
    },
  } as unknown as AgentSessionLike;
  const wrapper = new AgentSessionWrapper(inner, "channel", null, policy, { executionOwnership });
  return { wrapper, activeTools: () => [...activeTools] };
}

describe("a session whose execution config belongs to its caller", () => {
  it("takes a tool selection without writing the tools sidecar", async () => {
    const { wrapper } = wrapperOn("caller-tools-1", "caller");

    await wrapper.send({ type: "set_tools", toolNames: ["bash", "read"] });

    expect(wrapper.toolSelection).toEqual(["bash", "read"]);
    expect(sidecarTools.readSessionToolSelection("caller-tools-1")).toBeNull();
    expect(existsSync(toolSidecarPath("caller-tools-1"))).toBe(false);
  });

  it("moves the sandbox without writing the permission sidecar", async () => {
    const { wrapper } = wrapperOn("caller-sandbox-1", "caller");

    await wrapper.send({ type: "set_sandbox_mode", mode: "full-access" });

    expect(wrapper.sandboxPolicy).toEqual({ mode: "full-access", approval: "never" });
    expect(existsSync(sandboxSidecarPath("caller-sandbox-1"))).toBe(false);
  });

  it("keeps a session-wide approval in memory only", async () => {
    const { wrapper } = wrapperOn("caller-grant-1", "caller", ATTENDED_POLICY);
    const pending = wrapper.gates.runPermissionGate({
      toolCallId: "call-grant",
      kind: "escalation",
      command: "make -C /opt/toolchain",
      targetMode: "full-access",
      justification: "the toolchain lives outside the project",
    });

    await expect(wrapper.send({ type: "permission_decision", toolCallId: "call-grant", decision: "allowed_session" })).resolves.toEqual({
      resolved: true,
    });

    expect((await pending).decision).toBe("allow");
    expect(wrapper.sandboxPolicy.mode).toBe("full-access");
    expect(existsSync(sandboxSidecarPath("caller-grant-1"))).toBe(false);
  });

  it("reports the ownership so the browser can render the config read-only", async () => {
    const { wrapper } = wrapperOn("caller-state-1", "caller");

    const state = (await wrapper.send({ type: "get_state" })) as Record<string, unknown>;

    expect(state.executionOwnership).toBe("caller");
    expect(state.toolNames).toEqual("all");
    expect(state.sandboxPolicy).toEqual(CHANNEL_POLICY);
  });
});

describe("a session that owns its execution config", () => {
  it("still writes both sidecars", async () => {
    const { wrapper } = wrapperOn("self-tools-1", "session", ATTENDED_POLICY);

    await wrapper.send({ type: "set_tools", toolNames: ["bash"] });
    await wrapper.send({ type: "set_sandbox_mode", mode: "read-only" });

    expect(sidecarTools.readSessionToolSelection("self-tools-1")).toEqual(["bash"]);
    expect(sidecarSandbox.readSessionSandboxPolicy("self-tools-1")).toEqual({
      mode: "read-only",
      approval: "ask",
    });
  });

  it("reports the session as the owner", async () => {
    const { wrapper } = wrapperOn("self-state-1", "session");

    const state = (await wrapper.send({ type: "get_state" })) as Record<string, unknown>;

    expect(state.executionOwnership).toBe("session");
  });
});
