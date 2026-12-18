import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getPackageDir } from "@earendil-works/pi-coding-agent";
import { builtinExtensionFactories, builtinExtensionToolDefinitions } from "@/lib/server/builtin-extensions";

describe("builtin extension factories", () => {
  it("registers codemode and tool_search as inactive model-only tools", () => {
    expect(builtinExtensionFactories().length).toBeGreaterThanOrEqual(2);

    const registered = builtinExtensionToolDefinitions();
    const codemode = registered.find((tool) => tool.name === "codemode");
    const toolSearch = registered.find((tool) => tool.name === "tool_search");

    expect(codemode).toBeDefined();
    expect(codemode).toMatchObject({
      description: expect.stringContaining("Run JavaScript that calls other tools"),
      exposure: "model-only",
      defaultActive: false,
      parameters: {
        type: "object",
        required: ["code", "description"],
        properties: {
          code: { type: "string" },
          description: { type: "string", description: expect.stringContaining("active voice, 5-10 words") },
        },
      },
      constrainedSampling: { type: "json_schema", strict: "prefer" },
    });

    expect(toolSearch).toBeDefined();
    expect(toolSearch).toMatchObject({
      description: expect.stringContaining("Searches over deferred tool metadata"),
      exposure: "model-only",
      defaultActive: false,
      parameters: {
        type: "object",
        required: ["query"],
        properties: { query: { type: "string" }, limit: { type: "number" } },
      },
    });
  });

  it("keeps the codemode worker resolvable inside the external pi package layout", () => {
    const worker = join(getPackageDir(), "dist", "extensions", "codemode", "worker.js");
    expect(existsSync(worker)).toBe(true);
  });
});
