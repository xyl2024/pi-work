import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import type { ToolInfo } from "@/lib/server/pi-types";
import { createFakeAgentSession } from "./support/fake-agent-session";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-codemode-session-"));
  process.env.PI_WORK_DATA_DIR = dir;
});

afterAll(() => {
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(dir, { recursive: true, force: true });
});

const TOOLS: ToolInfo[] = [
  { name: "bash", description: "run a command", parameters: {}, exposure: "model-only" },
  { name: "read", description: "read a file", parameters: {}, exposure: "model-only" },
  {
    name: "codemode",
    description: "Run JavaScript that calls other tools",
    parameters: { type: "object", properties: { code: { type: "string" } } },
    exposure: "model-only",
  },
  {
    name: "tool_search",
    description: "Search for tools that are not loaded yet",
    parameters: { type: "object", properties: { query: { type: "string" } } },
    exposure: "model-only",
  },
];

interface ListedTool {
  name: string;
  active: boolean;
  exposure?: string;
}

function wrapperWithCodemode() {
  const fake = createFakeAgentSession({ tools: TOOLS });
  const wrapper = new AgentSessionWrapper(fake.inner, "user", null);
  return { fake, wrapper };
}

async function listed(wrapper: AgentSessionWrapper): Promise<ListedTool[]> {
  return (await wrapper.send({ type: "get_tools" })) as ListedTool[];
}

describe("codemode session activation", () => {
  it("leaves codemode inactive when it is not selected", async () => {
    const { fake, wrapper } = wrapperWithCodemode();

    wrapper.setToolSelection(["read"]);
    wrapper.applyActiveTools();

    expect(fake.activeToolNames()).toEqual(["read"]);
    const tools = await listed(wrapper);
    expect(tools.find((tool) => tool.name === "codemode")).toMatchObject({ active: false, exposure: "model-only" });
  });

  it("activates codemode through the session tool selection and deactivates it again", async () => {
    const { fake, wrapper } = wrapperWithCodemode();

    await wrapper.send({ type: "set_tools", toolNames: ["read", "codemode"] });
    expect(fake.activeToolNames()).toEqual(["read", "codemode"]);
    expect((await listed(wrapper)).find((tool) => tool.name === "codemode")?.active).toBe(true);

    await wrapper.send({ type: "set_tools", toolNames: ["read"] });
    expect(fake.activeToolNames()).toEqual(["read"]);
    expect((await listed(wrapper)).find((tool) => tool.name === "codemode")?.active).toBe(false);
  });

  it("activates codemode alongside the other declarable tools under all", async () => {
    const { fake, wrapper } = wrapperWithCodemode();

    wrapper.setToolSelection("all");
    wrapper.applyActiveTools();

    expect(fake.activeToolNames()).toEqual(["bash", "read", "codemode", "tool_search"]);
  });

  it("activates tool_search only when the session selection includes it", async () => {
    const { fake, wrapper } = wrapperWithCodemode();

    wrapper.setToolSelection(["read"]);
    wrapper.applyActiveTools();
    expect(fake.activeToolNames()).toEqual(["read"]);
    expect((await listed(wrapper)).find((tool) => tool.name === "tool_search")).toMatchObject({
      active: false,
      exposure: "model-only",
    });

    await wrapper.send({ type: "set_tools", toolNames: ["read", "tool_search"] });
    expect(fake.activeToolNames()).toEqual(["read", "tool_search"]);
    expect((await listed(wrapper)).find((tool) => tool.name === "tool_search")?.active).toBe(true);
  });

  it("keeps pending on-demand tools that are not registered yet across recalculation", async () => {
    const fake = createFakeAgentSession({
      tools: TOOLS,
      activeToolNames: ["bash", "read"],
      restoredToolNames: ["bash", "read"],
      pendingToolNames: ["mcp__late__tool"],
    });
    const wrapper = new AgentSessionWrapper(fake.inner, "user", null);

    await wrapper.send({ type: "set_tools", toolNames: ["read"] });

    expect(fake.activeToolNames()).toEqual(["read"]);
    expect(fake.pendingToolNames()).toEqual(["mcp__late__tool"]);
  });

  it("keeps deferred tools restored by the session while recalculating the selected tools", async () => {
    const fake = createFakeAgentSession({
      tools: [
        ...TOOLS,
        {
          name: "mcp__notes__create",
          description: "Create a note",
          parameters: { type: "object", properties: { title: { type: "string" } } },
          exposure: "deferred",
        },
        { name: "mcp__notes__list", description: "List notes", parameters: {}, exposure: "deferred" },
      ],
      activeToolNames: ["bash", "read", "tool_search", "mcp__notes__create"],
    });
    const wrapper = new AgentSessionWrapper(fake.inner, "user", null);

    wrapper.setToolSelection(["read", "tool_search"]);
    wrapper.applyActiveTools();

    expect(fake.activeToolNames()).toEqual(["read", "tool_search", "mcp__notes__create"]);
    const tools = (await wrapper.send({ type: "get_tools" })) as Array<{
      name: string;
      active: boolean;
      parameters?: unknown;
    }>;
    expect(tools.map((tool) => tool.name)).toEqual(["bash", "read", "codemode", "tool_search", "mcp__notes__create"]);
    expect(tools.find((tool) => tool.name === "mcp__notes__create")).toMatchObject({
      active: true,
      parameters: { type: "object", properties: { title: { type: "string" } } },
    });
    expect(tools.find((tool) => tool.name === "mcp__notes__list")).toBeUndefined();
  });
});
