import { describe, expect, it } from "vitest";
import * as catalog from "@/lib/server/execution-catalog";
import * as schedulerOptions from "@/lib/server/scheduler/options";
import {
  readModelCatalog,
  readToolCatalog,
  readWorkspaceCatalog,
  type ExecutionCatalogDeps,
  type ModelCatalog,
} from "@/lib/server/execution-catalog";
import { ALWAYS_ON_TOOL_NAMES } from "@/lib/shared/tool-selection";

const models: ModelCatalog = {
  available: [{ provider: "anthropic", id: "claude-sonnet", name: "Claude Sonnet" }],
  thinkingLevels: { "anthropic:claude-sonnet": ["off", "low", "high"] },
  defaultModel: { provider: "anthropic", modelId: "claude-sonnet" },
};

const deps = (overrides: ExecutionCatalogDeps = {}): ExecutionCatalogDeps => ({
  readModels: async () => models,
  listTools: async () => [{ name: "read", description: "read a file" }],
  readAllowedRoots: async () => new Set(["/srv/one"]),
  ...overrides,
});

describe("readModelCatalog", () => {
  it("原样返回注入的模型目录，没有错误", async () => {
    await expect(readModelCatalog(deps())).resolves.toEqual({ catalog: models, error: null });
  });

  it("读取失败时降级为空目录并带上错误文本", async () => {
    const result = await readModelCatalog(
      deps({
        readModels: async () => {
          throw new Error("no runtime");
        },
      }),
    );

    expect(result.catalog).toEqual({ available: [], thinkingLevels: {}, defaultModel: null });
    expect(result.error).toBe("no runtime");
  });
});

describe("readWorkspaceCatalog", () => {
  it("允许目录排好序，每个目录都带常驻清单作为默认工具集", async () => {
    const catalog = await readWorkspaceCatalog(
      deps({ readAllowedRoots: async () => new Set(["/srv/two", "/srv/one"]) }),
    );

    expect(catalog.serverCwd).toBe(process.cwd());
    expect(catalog.roots).toEqual([
      { path: "/srv/one", defaultTools: [...ALWAYS_ON_TOOL_NAMES], isServerCwd: false },
      { path: "/srv/two", defaultTools: [...ALWAYS_ON_TOOL_NAMES], isServerCwd: false },
    ]);
  });

  it("只有与服务端 cwd 相同的目录被标成 isServerCwd", async () => {
    const catalog = await readWorkspaceCatalog(deps({ readAllowedRoots: async () => new Set([process.cwd()]) }));

    expect(catalog.roots).toEqual([
      { path: process.cwd(), defaultTools: [...ALWAYS_ON_TOOL_NAMES], isServerCwd: true },
    ]);
  });

  it("没有允许目录时返回空列表但保留 serverCwd", async () => {
    const catalog = await readWorkspaceCatalog(deps({ readAllowedRoots: async () => new Set() }));

    expect(catalog).toEqual({ serverCwd: process.cwd(), roots: [] });
  });
});

describe("readToolCatalog", () => {
  it("把工具名与描述规整成统一结构，缺描述补空串", async () => {
    const result = await readToolCatalog(
      "/srv/one",
      deps({
        listTools: async () => [
          { name: "read", description: "read a file" },
          { name: "bash", description: null },
        ],
      }),
    );

    expect(result).toEqual({
      tools: [
        { name: "read", description: "read a file" },
        { name: "bash", description: "" },
      ],
      error: null,
    });
  });

  it("把目录透给注入的探针", async () => {
    const seen: string[] = [];
    await readToolCatalog(
      "/srv/two",
      deps({
        listTools: async (cwd) => {
          seen.push(cwd);
          return [];
        },
      }),
    );

    expect(seen).toEqual(["/srv/two"]);
  });

  it("探针失败时降级为空清单并带上错误文本", async () => {
    const result = await readToolCatalog(
      "/srv/one",
      deps({
        listTools: async () => {
          throw new Error("probe exploded");
        },
      }),
    );

    expect(result).toEqual({ tools: [], error: "probe exploded" });
  });
});

describe("定时任务入口", () => {
  it("三个目录读取都直接指向共享模块的同一份实现", () => {
    expect(schedulerOptions.readModelCatalog).toBe(catalog.readModelCatalog);
    expect(schedulerOptions.readWorkspaceCatalog).toBe(catalog.readWorkspaceCatalog);
    expect(schedulerOptions.readToolCatalog).toBe(catalog.readToolCatalog);
  });
});
