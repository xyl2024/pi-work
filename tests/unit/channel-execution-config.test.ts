import { describe, expect, it } from "vitest";
import {
  CHANNEL_SANDBOX_OPTIONS,
  channelExecutionConfigOf,
  defaultChannelExecutionConfig,
  isChannelSandboxOption,
  normalizeChannelExecutionConfig,
  parseChannelToolSelection,
  readStoredToolSelection,
  type ChannelExecutionConfig,
} from "@/lib/shared/channel-execution-config";
import { sameSandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { ChannelRecord } from "@/lib/shared/channels/types";

function record(overrides: Partial<ChannelRecord> = {}): ChannelRecord {
  return {
    id: "ch-1",
    name: "phone",
    provider: "wechat",
    status: "connected",
    workspaceId: "/work",
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    toolNames: "all",
    sandboxPolicy: { mode: "workspace-write", approval: "never" },
    currentSessionId: null,
    syncBuf: "",
    accountId: null,
    userId: null,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("channel sandbox options", () => {
  it("offers exactly full access and auto-deny", () => {
    expect(CHANNEL_SANDBOX_OPTIONS.map((option) => option.value)).toEqual([
      { mode: "full-access", approval: "never" },
      { mode: "workspace-write", approval: "never" },
    ]);
  });

  it("labels each option for the sandbox control", () => {
    expect(CHANNEL_SANDBOX_OPTIONS.map((option) => option.labelKey)).toEqual([
      "channels.sandboxFullAccess",
      "channels.sandboxAutoDeny",
    ]);
  });

  it("accepts only the two channel options", () => {
    expect(isChannelSandboxOption({ mode: "full-access", approval: "never" })).toBe(true);
    expect(isChannelSandboxOption({ mode: "workspace-write", approval: "never" })).toBe(true);
    expect(isChannelSandboxOption({ mode: "workspace-write", approval: "ask" })).toBe(false);
    expect(isChannelSandboxOption({ mode: "read-only", approval: "never" })).toBe(false);
    expect(isChannelSandboxOption("full-access")).toBe(false);
  });

  it("compares policies with the shared sandbox policy rule", () => {
    expect(
      sameSandboxPolicy({ mode: "full-access", approval: "never" }, { mode: "full-access", approval: "never" }),
    ).toBe(true);
    expect(
      sameSandboxPolicy({ mode: "full-access", approval: "never" }, { mode: "workspace-write", approval: "never" }),
    ).toBe(false);
    expect(
      sameSandboxPolicy({ mode: "workspace-write", approval: "ask" }, { mode: "workspace-write", approval: "never" }),
    ).toBe(false);
  });
});

describe("channel execution config of a record", () => {
  it("carries the five execution fields from the channel record", () => {
    expect(
      channelExecutionConfigOf(
        record({
          workspaceId: "/w",
          modelProvider: "anthropic",
          modelId: "claude-x",
          thinkingLevel: "high",
          toolNames: ["bash", "read"],
          sandboxPolicy: { mode: "full-access", approval: "never" },
        }),
      ),
    ).toEqual({
      workspaceId: "/w",
      modelProvider: "anthropic",
      modelId: "claude-x",
      thinkingLevel: "high",
      toolNames: ["bash", "read"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });
  });

  it("leaves a fresh channel on every tool and auto-deny", () => {
    expect(defaultChannelExecutionConfig()).toEqual({
      workspaceId: null,
      modelProvider: null,
      modelId: null,
      thinkingLevel: null,
      toolNames: "all",
      sandboxPolicy: { mode: "workspace-write", approval: "never" },
    });
  });
});

const MODELS = [
  { provider: "anthropic", id: "claude-x" },
  { provider: "openai", id: "gpt-5" },
];

const THINKING_LEVELS = {
  "anthropic:claude-x": ["off", "low", "medium", "high"],
  "openai:gpt-5": ["off", "minimal", "low"],
};

const DEFAULT_MODEL = { provider: "openai", modelId: "gpt-5" };

function config(overrides: Partial<ChannelExecutionConfig> = {}): ChannelExecutionConfig {
  return { ...defaultChannelExecutionConfig(), workspaceId: "/work", ...overrides };
}

describe("normalizeChannelExecutionConfig", () => {
  it("keeps a config the catalogs agree with and says nothing", () => {
    const result = normalizeChannelExecutionConfig(
      config({
        modelProvider: "anthropic",
        modelId: "claude-x",
        thinkingLevel: "medium",
        toolNames: ["bash", "read"],
        sandboxPolicy: { mode: "full-access", approval: "never" },
      }),
      {
        models: MODELS,
        thinkingLevels: THINKING_LEVELS,
        defaultModel: DEFAULT_MODEL,
        toolNames: ["bash", "read", "edit"],
      },
    );

    expect(result.notes).toEqual([]);
    expect(result.effective).toEqual(
      config({
        modelProvider: "anthropic",
        modelId: "claude-x",
        thinkingLevel: "medium",
        toolNames: ["bash", "read"],
        sandboxPolicy: { mode: "full-access", approval: "never" },
      }),
    );
  });

  it("falls back to the default model when the configured one is gone", () => {
    const result = normalizeChannelExecutionConfig(config({ modelProvider: "anthropic", modelId: "claude-gone" }), {
      models: MODELS,
      thinkingLevels: THINKING_LEVELS,
      defaultModel: DEFAULT_MODEL,
    });

    expect(result.effective.modelProvider).toBeNull();
    expect(result.effective.modelId).toBeNull();
    expect(result.notes).toEqual([{ field: "model", used: "openai:gpt-5" }]);
  });

  it("leaves model and reasoning to pi when the channel sets neither", () => {
    const result = normalizeChannelExecutionConfig(config(), {
      models: MODELS,
      thinkingLevels: THINKING_LEVELS,
      defaultModel: DEFAULT_MODEL,
    });

    expect(result.effective.modelProvider).toBeNull();
    expect(result.effective.modelId).toBeNull();
    expect(result.effective.thinkingLevel).toBeNull();
    expect(result.notes).toEqual([]);
  });

  it("converges an unsupported reasoning level to the highest the model allows", () => {
    const result = normalizeChannelExecutionConfig(
      config({ modelProvider: "openai", modelId: "gpt-5", thinkingLevel: "high" }),
      { models: MODELS, thinkingLevels: THINKING_LEVELS, defaultModel: DEFAULT_MODEL },
    );

    expect(result.effective.thinkingLevel).toBe("low");
    expect(result.notes).toEqual([{ field: "thinkingLevel", used: "low" }]);
  });

  it("judges the reasoning level against the default model when the channel follows it", () => {
    const result = normalizeChannelExecutionConfig(config({ thinkingLevel: "max" }), {
      models: MODELS,
      thinkingLevels: THINKING_LEVELS,
      defaultModel: DEFAULT_MODEL,
    });

    expect(result.effective.thinkingLevel).toBe("low");
    expect(result.notes).toEqual([{ field: "thinkingLevel", used: "low" }]);
  });

  it("drops a reasoning level nobody knows when the model capabilities are unknown", () => {
    const result = normalizeChannelExecutionConfig(config({ thinkingLevel: "turbo" }), {});

    expect(result.effective.thinkingLevel).toBeNull();
    expect(result.notes).toEqual([{ field: "thinkingLevel", used: "" }]);
  });

  it("keeps a known reasoning level when the model capabilities are unknown", () => {
    const result = normalizeChannelExecutionConfig(config({ thinkingLevel: "high" }), {});

    expect(result.effective.thinkingLevel).toBe("high");
    expect(result.notes).toEqual([]);
  });

  it("filters tool names the catalog no longer knows and keeps wildcards", () => {
    const result = normalizeChannelExecutionConfig(config({ toolNames: ["bash", "gone", "pi_work_*"] }), {
      toolNames: ["bash", "read", "edit", "pi_work_ui", "pi_work_list_recent_sessions"],
    });

    expect(result.effective.toolNames).toEqual(["bash", "pi_work_*"]);
    expect(result.notes).toEqual([{ field: "toolNames", used: "bash, pi_work_*" }]);
  });

  it("leaves every tool and untouched tool lists alone", () => {
    expect(
      normalizeChannelExecutionConfig(config({ toolNames: "all" }), { toolNames: ["bash"] }).effective.toolNames,
    ).toBe("all");
    expect(normalizeChannelExecutionConfig(config({ toolNames: ["gone"] }), {}).effective.toolNames).toEqual(["gone"]);
  });

  it("falls back to auto-deny when the sandbox value is not one of the two channel options", () => {
    const result = normalizeChannelExecutionConfig(
      config({ sandboxPolicy: { mode: "workspace-write", approval: "ask" } }),
      {},
    );

    expect(result.effective.sandboxPolicy).toEqual({ mode: "workspace-write", approval: "never" });
    expect(result.notes).toEqual([{ field: "sandboxPolicy", used: "workspace-write/never" }]);
  });

  it("collects a note per degraded field without touching the input config", () => {
    const input = config({
      modelProvider: "anthropic",
      modelId: "claude-gone",
      thinkingLevel: "max",
      toolNames: ["gone"],
      sandboxPolicy: { mode: "read-only", approval: "never" },
    });
    const snapshot = JSON.parse(JSON.stringify(input));

    const result = normalizeChannelExecutionConfig(input, {
      models: MODELS,
      thinkingLevels: THINKING_LEVELS,
      defaultModel: DEFAULT_MODEL,
      toolNames: ["bash"],
    });

    expect(result.notes.map((note) => note.field)).toEqual(["model", "thinkingLevel", "toolNames", "sandboxPolicy"]);
    expect(input).toEqual(snapshot);
  });

  it("judges nothing against a catalog it failed to read", () => {
    const model = normalizeChannelExecutionConfig(
      config({ modelProvider: "anthropic", modelId: "claude-x", thinkingLevel: "high", toolNames: ["bash"] }),
      { models: [], thinkingLevels: {}, defaultModel: null, toolNames: [] },
    );

    expect(model.effective).toEqual(
      config({ modelProvider: "anthropic", modelId: "claude-x", thinkingLevel: "high", toolNames: ["bash"] }),
    );
    expect(model.notes).toEqual([]);
  });

  it("keeps wildcard-only and every-tool selections away from a catalog that bans them", () => {
    expect(
      normalizeChannelExecutionConfig(config({ toolNames: ["pi_work_*"] }), { toolNames: ["bash"] }).notes,
    ).toEqual([]);
  });

  it("drops a tool selection down to nothing when every name is gone", () => {
    const result = normalizeChannelExecutionConfig(config({ toolNames: ["gone", "lost"] }), {
      toolNames: ["bash"],
    });

    expect(result.effective.toolNames).toEqual([]);
    expect(result.notes).toEqual([{ field: "toolNames", used: "" }]);
  });
});

describe("channel tool selection parsing", () => {
  it("accepts all tools and a list of names", () => {
    expect(parseChannelToolSelection("all")).toBe("all");
    expect(parseChannelToolSelection(["bash", "read*"])).toEqual(["bash", "read*"]);
  });

  it("refuses anything that is not a selection", () => {
    expect(parseChannelToolSelection("bash")).toBeNull();
    expect(parseChannelToolSelection([])).toBeNull();
    expect(parseChannelToolSelection(["bash", ""])).toBeNull();
    expect(parseChannelToolSelection([1])).toBeNull();
    expect(parseChannelToolSelection(null)).toBeNull();
  });

  it("reads a stored selection, falling back to all tools", () => {
    expect(readStoredToolSelection(JSON.stringify("all"))).toBe("all");
    expect(readStoredToolSelection(JSON.stringify(["bash"]))).toEqual(["bash"]);
    expect(readStoredToolSelection("{oops")).toBe("all");
    expect(readStoredToolSelection(undefined)).toBe("all");
    expect(readStoredToolSelection(JSON.stringify([]))).toBe("all");
  });
});
