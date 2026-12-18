import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  getPackageDir,
  type ExtensionAPI,
  type ExtensionFactory,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { builtinExtensionFactories, builtinExtensionToolDefinitions } from "@/lib/server/builtin-extensions";

function captureTools(factory: ExtensionFactory): ToolDefinition[] {
  const tools: ToolDefinition[] = [];
  const api = {
    registerTool: (tool: ToolDefinition) => {
      tools.push(tool);
    },
  } as unknown as ExtensionAPI;
  factory(api);
  return tools;
}

describe("builtin extension factories", () => {
  it("registers codemode as an inactive model-only tool", () => {
    const factories = builtinExtensionFactories();
    expect(factories.length).toBeGreaterThan(0);

    const registered = factories.flatMap(captureTools);
    const codemode = registered.find((tool) => tool.name === "codemode");

    expect(codemode).toBeDefined();
    expect(codemode?.description).toContain("Run JavaScript that calls other tools");
    expect(codemode?.parameters).toMatchObject({ type: "object", properties: { code: { type: "string" } } });
    expect(codemode).toMatchObject({ exposure: "model-only", defaultActive: false });
  });

  it("probes definitions without starting a pi runtime", () => {
    const probed = builtinExtensionToolDefinitions();
    const codemode = probed.find((tool) => tool.name === "codemode");

    expect(codemode).toMatchObject({
      description: expect.stringContaining("Run JavaScript that calls other tools"),
      exposure: "model-only",
      defaultActive: false,
    });
    expect(codemode?.parameters).toMatchObject({ type: "object", properties: { code: { type: "string" } } });
  });

  it("keeps the codemode worker resolvable inside the external pi package layout", () => {
    const worker = join(getPackageDir(), "dist", "extensions", "codemode", "worker.js");
    expect(existsSync(worker)).toBe(true);
  });
});
