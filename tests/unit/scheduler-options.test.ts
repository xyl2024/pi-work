import { describe, expect, it } from "vitest";
import {
  readModelCatalog,
  readToolCatalog,
  readWorkspaceCatalog,
  type SchedulerCatalogDeps,
  type SchedulerModelCatalog,
} from "@/lib/server/scheduler/options";
import { ALWAYS_ON_TOOL_NAMES } from "@/lib/shared/tool-selection";

const models: SchedulerModelCatalog = {
  available: [{ provider: "anthropic", id: "claude-sonnet", name: "Claude Sonnet" }],
  thinkingLevels: { "anthropic:claude-sonnet": ["off", "low", "high"] },
  defaultModel: { provider: "anthropic", modelId: "claude-sonnet" },
};

const deps = (overrides: SchedulerCatalogDeps = {}): SchedulerCatalogDeps => ({
  readModels: async () => models,
  listTools: async () => [
    { name: "read", description: "read a file" },
    { name: "bash", description: null },
  ],
  readAllowedRoots: async () => new Set(["/srv/two", "/srv/one"]),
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

  it("非 Error 抛出也转成字符串", async () => {
    const result = await readModelCatalog(
      deps({
        readModels: async () => {
          throw "boom";
        },
      }),
    );

    expect(result.error).toBe("boom");
  });
});

describe("readWorkspaceCatalog", () => {
  it("允许目录排好序，每个目录都带常驻清单作为默认工具集", async () => {
    const catalog = await readWorkspaceCatalog(deps());

    expect(catalog.roots.map((root) => root.path)).toEqual(["/srv/one", "/srv/two"]);
    expect(catalog.roots[0].defaultTools).toEqual([...ALWAYS_ON_TOOL_NAMES]);
  });

  it("只有与服务端 cwd 相同的目录被标成 isServerCwd", async () => {
    const catalog = await readWorkspaceCatalog(deps({ readAllowedRoots: async () => new Set([process.cwd()]) }));

    expect(catalog.serverCwd).toBe(process.cwd());
    expect(catalog.roots).toEqual([
      { path: process.cwd(), defaultTools: [...ALWAYS_ON_TOOL_NAMES], isServerCwd: true },
    ]);
  });

  it("没有允许目录时返回空列表但保留 serverCwd", async () => {
    const catalog = await readWorkspaceCatalog(deps({ readAllowedRoots: async () => new Set() }));

    expect(catalog.serverCwd).toBe(process.cwd());
    expect(catalog.roots).toEqual([]);
  });

  it("每个允许目录的默认工具集都是同一份常驻清单", async () => {
    const catalog = await readWorkspaceCatalog(deps());

    expect(catalog.roots.map((root) => root.defaultTools)).toEqual([
      [...ALWAYS_ON_TOOL_NAMES],
      [...ALWAYS_ON_TOOL_NAMES],
    ]);
  });
});

describe("readToolCatalog", () => {
  it("把工具名与描述规整成统一结构", async () => {
    await expect(readToolCatalog("/srv/one", deps())).resolves.toEqual({
      tools: [
        { name: "read", description: "read a file" },
        { name: "bash", description: "" },
      ],
      error: null,
    });
  });

  it("缺描述的项补成空串", async () => {
    const result = await readToolCatalog(
      "/srv/one",
      deps({ listTools: async () => [{ name: "read" }, { name: "bash", description: undefined }] }),
    );

    expect(result.tools).toEqual([
      { name: "read", description: "" },
      { name: "bash", description: "" },
    ]);
    expect(result.error).toBeNull();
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
    await expect(
      readToolCatalog(
        "/srv/one",
        deps({
          listTools: async () => {
            throw new Error("probe exploded");
          },
        }),
      ),
    ).resolves.toEqual({ tools: [], error: "probe exploded" });
  });
});
