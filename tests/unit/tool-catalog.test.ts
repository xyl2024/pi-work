import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { listDeclarableTools } from "@/lib/server/tool-catalog";
import { celebrateTool } from "@/lib/server/celebrate-tool";
import { piWorkUiTool } from "@/lib/server/pi-work-ui-tool";
import { piWorkTools } from "@/lib/server/self-tools/pi-work-tools";
import { webTools } from "@/lib/server/web-tools";
import { ALWAYS_ON_TOOL_NAMES, isAlwaysOnToolName } from "@/lib/shared/tool-selection";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";

const mocks = vi.hoisted(() => ({
  supervisor: { link: vi.fn(), isRunning: vi.fn(() => true) },
}));

vi.mock("@/lib/server/agent-host/supervisor", () => ({
  getAgentHostSupervisor: () => mocks.supervisor,
}));

import { POST } from "@/app/api/agent/tools/route";

const names = (tools: Array<{ name: string }>): string[] => tools.map((tool) => tool.name);
const powershellExpected = process.platform === "win32";

function expectedCatalog(source: "user" | "scheduled" | "subagent"): string[] {
  return ALWAYS_ON_TOOL_NAMES.filter((name) => {
    if (name === "powershell" && !powershellExpected) return false;
    if (name === "subagent" && source === "subagent") return false;
    return true;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PI_WORK_AGENT_IN_PROCESS;
  mocks.supervisor.link.mockReset();
  mocks.supervisor.isRunning.mockReturnValue(true);
});

describe("declarable tool catalog", () => {
  it("lists exactly the always-on tools available on this platform", () => {
    for (const source of ["user", "scheduled", "subagent"] as const) {
      const tools = names(listDeclarableTools({ cwd: process.cwd(), source }));
      expect(tools.sort(), source).toEqual(expectedCatalog(source).sort());
    }
  });

  it("offers bash everywhere and powershell only where the platform can run it", () => {
    const tools = names(listDeclarableTools({ cwd: process.cwd(), source: "user" }));
    expect(tools).toContain("bash");
    expect(tools.includes("powershell")).toBe(powershellExpected);
  });

  it("leaves the removed filesystem tools out", () => {
    const tools = names(listDeclarableTools({ cwd: process.cwd(), source: "user" }));
    for (const removed of ["grep", "find", "ls"]) expect(tools).not.toContain(removed);
  });

  it("keeps the deferred web tools out of the declarable catalog for every source", () => {
    for (const source of ["user", "scheduled", "subagent"] as const) {
      const tools = names(listDeclarableTools({ cwd: process.cwd(), source }));
      expect(tools).not.toContain("web_search");
      expect(tools).not.toContain("web_fetch");
    }
  });

  it("keeps celebrate deferred so it only enters through tool_search", () => {
    expect(celebrateTool.exposure).toBe("deferred");
    expect(celebrateTool.description).toContain("Search terms:");
    for (const source of ["user", "scheduled", "subagent"] as const) {
      expect(names(listDeclarableTools({ cwd: process.cwd(), source }))).not.toContain("celebrate");
    }
  });

  it("marks every Pi Work tool outside the always-on list as deferred", () => {
    for (const tool of [...webTools, celebrateTool, ...piWorkTools, piWorkUiTool]) {
      expect(isAlwaysOnToolName(tool.name), tool.name).toBe(false);
      expect(tool.exposure, tool.name).toBe("deferred");
    }
  });

  it("keeps the visual replies tool out of the catalog whether the switch is on or off", () => {
    for (const visualRepliesEnabled of [true, false]) {
      const tools = names(listDeclarableTools({ cwd: process.cwd(), source: "user", visualRepliesEnabled }));
      expect(tools, `visualRepliesEnabled=${visualRepliesEnabled}`).not.toContain("pi_work_ui");
      expect(tools, `visualRepliesEnabled=${visualRepliesEnabled}`).toContain("ask_user_questions");
    }
  });

  it("carries the tool schema and marks every catalog entry as usable", () => {
    const bash = listDeclarableTools({ cwd: process.cwd(), source: "user" }).find((tool) => tool.name === "bash");
    expect(bash?.active).toBe(true);
    expect(bash?.parameters).toMatchObject({ type: "object", properties: { command: { type: "string" } } });
  });

  it("lists codemode for both user and subagent with its description, schema and model-only exposure", () => {
    for (const source of ["user", "subagent"] as const) {
      const tool = listDeclarableTools({ cwd: process.cwd(), source }).find((entry) => entry.name === "codemode");
      expect(tool, source).toBeDefined();
      expect(tool).toMatchObject({ active: true, exposure: "model-only" });
      expect(tool?.description).toContain("Run JavaScript that calls other tools");
      expect(tool?.parameters).toMatchObject({
        type: "object",
        required: ["code", "description"],
        properties: { code: { type: "string" }, description: { type: "string" } },
      });
    }
  });

  it("lists codemode whether or not visual replies are enabled", () => {
    for (const visualRepliesEnabled of [true, false]) {
      for (const source of ["user", "subagent"] as const) {
        const listed = names(listDeclarableTools({ cwd: process.cwd(), source, visualRepliesEnabled }));
        expect(listed, `${source}/${visualRepliesEnabled}`).toContain("codemode");
      }
    }
  });

  it("lists tool_search for both sources with its description, schema and model-only exposure", () => {
    for (const source of ["user", "subagent"] as const) {
      const tool = listDeclarableTools({ cwd: process.cwd(), source }).find((entry) => entry.name === "tool_search");
      expect(tool, source).toBeDefined();
      expect(tool).toMatchObject({ active: true, exposure: "model-only" });
      expect(tool?.description).toContain("Searches over deferred tool metadata");
      expect(tool?.parameters).toMatchObject({
        type: "object",
        required: ["query"],
        properties: { query: { type: "string" }, limit: { type: "number" } },
      });
    }
  });

  it("lists tool_search whether or not visual replies are enabled", () => {
    for (const visualRepliesEnabled of [true, false]) {
      for (const source of ["user", "subagent"] as const) {
        const listed = names(listDeclarableTools({ cwd: process.cwd(), source, visualRepliesEnabled }));
        expect(listed, `${source}/${visualRepliesEnabled}`).toContain("tool_search");
      }
    }
  });
});

describe("POST /api/agent/tools", () => {
  function wireHost(): void {
    const pair = createMemoryLinkPair();
    const host = createAgentHost({
      link: pair.host,
      idleExitMs: 60_000,
      onStop: () => {},
      openSession: async () => {
        throw new Error("the tool catalog must not open a session");
      },
      toolCatalog: (input) => listDeclarableTools(input),
    });
    pair.host.onFrame((frame) => {
      if (frame.type === "command") host.handleCommand(frame);
    });
    mocks.supervisor.link.mockReturnValue(pair.mother);
  }

  it("asks the agent host for the catalog instead of opening a session", async () => {
    wireHost();
    const response = await POST(
      new Request("http://localhost/api/agent/tools", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cwd: process.cwd() }),
      }),
    );
    const body = (await response.json()) as { success?: boolean; data?: { available: Array<{ name: string }> } };

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(names(body.data?.available ?? []).sort()).toEqual(
      names(listDeclarableTools({ cwd: process.cwd(), source: "user" })).sort(),
    );
    expect(names(body.data?.available ?? [])).toContain("codemode");
    expect(names(body.data?.available ?? [])).toContain("tool_search");
  });

  it("answers from this process without starting a host when none is running", async () => {
    mocks.supervisor.isRunning.mockReturnValue(false);
    const response = await POST(
      new Request("http://localhost/api/agent/tools", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cwd: process.cwd() }),
      }),
    );
    const body = (await response.json()) as { data?: { available: Array<{ name: string }> } };

    expect(response.status).toBe(200);
    expect(names(body.data?.available ?? []).sort()).toEqual(
      names(listDeclarableTools({ cwd: process.cwd(), source: "user" })).sort(),
    );
    expect(names(body.data?.available ?? [])).toContain("codemode");
    expect(mocks.supervisor.link).not.toHaveBeenCalled();
  });

  it("lists the same catalog in the in-process mode", async () => {
    process.env.PI_WORK_AGENT_IN_PROCESS = "1";
    const response = await POST(
      new Request("http://localhost/api/agent/tools", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cwd: process.cwd() }),
      }),
    );
    const body = (await response.json()) as { data?: { available: Array<{ name: string }> } };

    expect(response.status).toBe(200);
    expect(names(body.data?.available ?? []).sort()).toEqual(
      names(listDeclarableTools({ cwd: process.cwd(), source: "user" })).sort(),
    );
    expect(names(body.data?.available ?? [])).toContain("codemode");
    expect(names(body.data?.available ?? [])).toContain("tool_search");
    expect(mocks.supervisor.link).not.toHaveBeenCalled();
  });
});
