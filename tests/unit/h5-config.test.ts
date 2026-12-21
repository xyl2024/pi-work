import { describe, expect, it } from "vitest";
import {
  DEFAULT_H5_CONFIG,
  h5ConfigEquals,
  h5ConfigProblem,
  isModelAllowed,
  normalizeAllowedModels,
  normalizeH5Config,
  selectAllowedModels,
  validateH5ConfigInput,
} from "@/lib/shared/h5-config";
import { DEFAULT_CWD_TOOL_NAMES } from "@/lib/shared/tool-selection";

describe("normalizeAllowedModels", () => {
  it("reads missing and null as every model allowed", () => {
    expect(normalizeAllowedModels(undefined)).toBeNull();
    expect(normalizeAllowedModels(null)).toBeNull();
  });

  it("keeps an explicit whitelist", () => {
    expect(
      normalizeAllowedModels([
        { provider: "anthropic", modelId: "claude-x" },
        { provider: "openai", modelId: "gpt-5" },
      ]),
    ).toEqual([
      { provider: "anthropic", modelId: "claude-x" },
      { provider: "openai", modelId: "gpt-5" },
    ]);
  });

  it("rejects an empty whitelist", () => {
    expect(() => normalizeAllowedModels([])).toThrow(/allowedModels/);
  });

  it("rejects a non-array whitelist", () => {
    expect(() => normalizeAllowedModels("all")).toThrow(/allowedModels/);
  });

  it("rejects a model ref without provider and modelId", () => {
    expect(() => normalizeAllowedModels([{ provider: "anthropic" }])).toThrow(/allowedModels/);
  });
});

describe("normalizeH5Config", () => {
  it("falls back to the defaults for a missing value", () => {
    expect(normalizeH5Config(undefined)).toEqual(DEFAULT_H5_CONFIG);
    expect(normalizeH5Config(null)).toEqual(DEFAULT_H5_CONFIG);
    expect(normalizeH5Config({})).toEqual(DEFAULT_H5_CONFIG);
  });

  it("keeps a complete config", () => {
    expect(
      normalizeH5Config({
        enabled: true,
        slug: "abc",
        allowedModels: [{ provider: "openai", modelId: "gpt-5" }],
        toolNames: ["read", "bash"],
        sandboxPolicy: { mode: "full-access", approval: "never" },
        thinkingLevel: "high",
      }),
    ).toEqual({
      enabled: true,
      slug: "abc",
      allowedModels: [{ provider: "openai", modelId: "gpt-5" }],
      toolNames: ["read", "bash"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
      thinkingLevel: "high",
    });
  });

  it("prefills the default tool set when a stored entry has none", () => {
    expect(normalizeH5Config({}).toolNames).toEqual([...DEFAULT_CWD_TOOL_NAMES]);
    expect(normalizeH5Config({ toolNames: null }).toolNames).toEqual([...DEFAULT_CWD_TOOL_NAMES]);
  });

  it("rejects an empty tool set", () => {
    expect(() => normalizeH5Config({ toolNames: [] })).toThrow(/toolNames/);
  });

  it("rejects a non-string tool set", () => {
    expect(() => normalizeH5Config({ toolNames: ["read", 7] })).toThrow(/toolNames/);
  });

  it("migrates a pre-rename tool name", () => {
    expect(normalizeH5Config({ toolNames: ["read", "spawn_subagent", "subagent"] }).toolNames).toEqual([
      "read",
      "subagent",
    ]);
  });

  it("defaults to writing this project while asking", () => {
    expect(normalizeH5Config({}).sandboxPolicy).toEqual({ mode: "workspace-write", approval: "ask" });
  });

  it("reads the legacy permissionMode value as the policy it stood for", () => {
    expect(normalizeH5Config({ permissionMode: "confirm" }).sandboxPolicy).toEqual({
      mode: "workspace-write",
      approval: "ask",
    });
    expect(normalizeH5Config({ permissionMode: "full_access" }).sandboxPolicy).toEqual({
      mode: "full-access",
      approval: "never",
    });
    expect(normalizeH5Config({ permissionMode: "auto_deny" }).sandboxPolicy).toEqual({
      mode: "workspace-write",
      approval: "ask",
    });
  });

  it("rejects a policy that is not a sandbox mode plus an approval", () => {
    expect(() => normalizeH5Config({ sandboxPolicy: { mode: "yolo", approval: "ask" } })).toThrow(/sandboxPolicy/);
    expect(() => normalizeH5Config({ sandboxPolicy: { mode: "read-only" } })).toThrow(/sandboxPolicy/);
    expect(() => normalizeH5Config({ permissionMode: "yolo" })).toThrow(/sandboxPolicy/);
  });

  it("rejects an unknown thinking level and keeps a known one", () => {
    expect(normalizeH5Config({ thinkingLevel: "high" }).thinkingLevel).toBe("high");
    expect(normalizeH5Config({ thinkingLevel: null }).thinkingLevel).toBeNull();
    expect(() => normalizeH5Config({ thinkingLevel: "extreme" })).toThrow(/thinkingLevel/);
  });

  it("rejects a whitelist that is explicitly empty", () => {
    expect(() => normalizeH5Config({ allowedModels: [] })).toThrow(/allowedModels/);
  });

  it("reads a non-object as the defaults", () => {
    expect(normalizeH5Config("nope")).toEqual(DEFAULT_H5_CONFIG);
  });
});

const AVAILABLE_MODELS = [
  { provider: "anthropic", modelId: "claude", name: "Claude" },
  { provider: "openai", modelId: "gpt-5", name: "GPT-5" },
  { provider: "openai", modelId: "o4", name: "o4" },
];

describe("selectAllowedModels", () => {
  it("keeps every model when no whitelist is configured", () => {
    expect(selectAllowedModels(AVAILABLE_MODELS, null)).toEqual(AVAILABLE_MODELS);
  });

  it("keeps only the whitelisted models and their order", () => {
    expect(
      selectAllowedModels(AVAILABLE_MODELS, [
        { provider: "openai", modelId: "o4" },
        { provider: "anthropic", modelId: "claude" },
      ]).map((model) => model.name),
    ).toEqual(["Claude", "o4"]);
  });

  it("matches a whitelist entry against both provider and model id", () => {
    expect(selectAllowedModels(AVAILABLE_MODELS, [{ provider: "openai", modelId: "claude" }])).toEqual([]);
  });

  it("returns nothing for a whitelist without a known model", () => {
    expect(selectAllowedModels(AVAILABLE_MODELS, [{ provider: "x", modelId: "y" }])).toEqual([]);
  });
});

describe("isModelAllowed", () => {
  it("allows any model without a whitelist", () => {
    expect(isModelAllowed(null, { provider: "x", modelId: "y" })).toBe(true);
  });

  it("checks the whitelist by provider and model id", () => {
    const allowed = [{ provider: "openai", modelId: "gpt-5" }];

    expect(isModelAllowed(allowed, { provider: "openai", modelId: "gpt-5" })).toBe(true);
    expect(isModelAllowed(allowed, { provider: "openai", modelId: "o4" })).toBe(false);
    expect(isModelAllowed(allowed, { provider: "anthropic", modelId: "gpt-5" })).toBe(false);
  });
});

describe("h5ConfigProblem", () => {
  it("accepts a config with an open whitelist and a tool set", () => {
    expect(h5ConfigProblem(DEFAULT_H5_CONFIG)).toBeNull();
  });

  it("flags an explicitly empty whitelist", () => {
    expect(h5ConfigProblem({ ...DEFAULT_H5_CONFIG, allowedModels: [] })).toBe("allowedModels");
  });

  it("flags an empty tool set", () => {
    expect(h5ConfigProblem({ ...DEFAULT_H5_CONFIG, toolNames: [] })).toBe("toolNames");
  });
});

describe("validateH5ConfigInput", () => {
  it("requires an explicit non-empty tool set", () => {
    expect(() => validateH5ConfigInput({})).toThrow(/toolNames/);
    expect(() => validateH5ConfigInput({ toolNames: null })).toThrow(/toolNames/);
    expect(() => validateH5ConfigInput({ toolNames: [] })).toThrow(/toolNames/);
  });

  it("keeps a complete input", () => {
    expect(
      validateH5ConfigInput({
        allowedModels: null,
        toolNames: ["read"],
        sandboxPolicy: { mode: "full-access", approval: "never" },
        thinkingLevel: null,
      }),
    ).toEqual({
      enabled: false,
      slug: null,
      allowedModels: null,
      toolNames: ["read"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
      thinkingLevel: null,
    });
  });

  it("rejects a non-object input", () => {
    expect(() => validateH5ConfigInput(undefined)).toThrow(/config/);
  });
});

describe("h5ConfigEquals", () => {
  it("compares every field including whitelist order", () => {
    const base = normalizeH5Config({
      enabled: true,
      slug: "abc",
      allowedModels: [{ provider: "openai", modelId: "gpt-5" }],
      toolNames: ["read"],
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      thinkingLevel: null,
    });

    expect(h5ConfigEquals(base, { ...base })).toBe(true);
    expect(h5ConfigEquals(base, { ...base, slug: "other" })).toBe(false);
    expect(h5ConfigEquals(base, { ...base, toolNames: ["bash"] })).toBe(false);
    expect(h5ConfigEquals(base, { ...base, allowedModels: null })).toBe(false);
  });
});
