import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSandbox } from "./sandbox";
import { createFakeAgentSession, FAKE_TOOLS } from "./support/fake-agent-session";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { cacheSessionPath } from "@/lib/server/sessions/reader";
import { deleteSession } from "@/lib/server/sessions/mutations";
import { ALWAYS_ON_TOOL_NAMES } from "@/lib/shared/tool-selection";

describe("session default tool set", () => {
  it("opens the always-on tool set when no execution selection is given", async () => {
    createSandbox("pi-work-cwd-tools-default-");
    expect(ALWAYS_ON_TOOL_NAMES).toEqual([
      "bash",
      "powershell",
      "wait_command",
      "read",
      "write",
      "edit",
      "subagent",
      "tool_search",
      "codemode",
      "ask_user_questions",
    ]);
    expect(ALWAYS_ON_TOOL_NAMES).not.toContain("pi_work_ui");

    const fake = createFakeAgentSession({
      sessionId: "default-tools-session",
      tools: [...FAKE_TOOLS, { name: "mcp__notes__create", description: "note", parameters: {}, exposure: "deferred" }],
      activeToolNames: [],
    });
    const wrapper = new AgentSessionWrapper(fake.inner, "user", "/tmp/project");
    expect(wrapper.toolSelection).toBe("all");
    wrapper.applyActiveTools();
    expect(fake.activeToolNames()).toEqual(["bash", "read"]);
  });

  it("keeps legacy cwd and session tool files untouched while a session changes tools", async () => {
    const sandbox = createSandbox("pi-work-legacy-tool-files-");
    const cwd = join(sandbox.root, "project");
    mkdirSync(cwd, { recursive: true });
    const cwdConfigPath = join(sandbox.dataDir, "cwd-tools.json");
    const cwdConfig = JSON.stringify({ [cwd]: ["read"] });
    writeFileSync(cwdConfigPath, cwdConfig, "utf8");
    const sidecarDir = join(sandbox.dataDir, "session-tools");
    mkdirSync(sidecarDir, { recursive: true });
    const sidecarPath = join(sidecarDir, "legacy-session-01.json");
    const sidecar = JSON.stringify({ selection: ["read"], updatedAt: "2025-01-01T00:00:00.000Z" });
    writeFileSync(sidecarPath, sidecar, "utf8");

    const fake = createFakeAgentSession({ sessionId: "legacy-session-01" });
    const wrapper = new AgentSessionWrapper(fake.inner, "user", cwd);
    wrapper.start();
    await wrapper.send({ type: "set_tools", toolNames: ["read"] });
    expect(wrapper.toolSelection).toEqual(["read"]);
    expect(readFileSync(cwdConfigPath, "utf8")).toBe(cwdConfig);
    expect(readFileSync(sidecarPath, "utf8")).toBe(sidecar);
    wrapper.destroy();
  });

  it("still removes a deleted session's sidecar and leaves the legacy cwd config alone", async () => {
    const sandbox = createSandbox("pi-work-delete-tool-sidecar-");
    const cwdConfigPath = join(sandbox.dataDir, "cwd-tools.json");
    writeFileSync(cwdConfigPath, JSON.stringify({ "/tmp/work": ["read"] }), "utf8");
    const sidecarDir = join(sandbox.dataDir, "session-tools");
    mkdirSync(sidecarDir, { recursive: true });
    const sidecarPath = join(sidecarDir, "delete-session-02.json");
    writeFileSync(sidecarPath, JSON.stringify({ selection: ["read"], updatedAt: "2025-01-01T00:00:00.000Z" }), "utf8");
    const filePath = join(sandbox.dataDir, "delete-session-02.jsonl");
    writeFileSync(
      filePath,
      `${JSON.stringify({ type: "session", version: 3, id: "delete-session-02", cwd: "/tmp/work" })}\n`,
      "utf8",
    );
    cacheSessionPath("delete-session-02", filePath);

    await deleteSession("delete-session-02", async () => {});

    expect(existsSync(sidecarPath)).toBe(false);
    expect(existsSync(cwdConfigPath)).toBe(true);
  });
});
