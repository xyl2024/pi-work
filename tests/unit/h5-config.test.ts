import { describe, expect, it } from "vitest";
import {
  DEFAULT_H5_CONFIG,
  h5ConfigEquals,
  normalizeAllowedModels,
  normalizeH5Config,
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
        permissionMode: "full_access",
        thinkingLevel: "high",
      }),
    ).toEqual({
      enabled: true,
      slug: "abc",
      allowedModels: [{ provider: "openai", modelId: "gpt-5" }],
      toolNames: ["read", "bash"],
      permissionMode: "full_access",
      thinkingLevel: "high",
    });
  });

  it("prefills the default tool set when it is absent", () => {
    expect(normalizeH5Config({}).toolNames).toEqual([...DEFAULT_CWD_TOOL_NAMES]);
  });

  it("rejects an empty tool set", () => {
    expect(() => normalizeH5Config({ toolNames: [] })).toThrow(/toolNames/);
  });

  it("rejects a non-string tool set", () => {
    expect(() => normalizeH5Config({ toolNames: ["read", 7] })).toThrow(/toolNames/);
  });

  it("accepts only the two foreground permission modes", () => {
    expect(normalizeH5Config({ permissionMode: "confirm" }).permissionMode).toBe("confirm");
    expect(normalizeH5Config({ permissionMode: "full_access" }).permissionMode).toBe("full_access");
    expect(normalizeH5Config({}).permissionMode).toBe("confirm");
    expect(() => normalizeH5Config({ permissionMode: "auto_deny" })).toThrow(/permissionMode/);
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

describe("h5ConfigEquals", () => {
  it("compares every field including whitelist order", () => {
    const base = normalizeH5Config({
      enabled: true,
      slug: "abc",
      allowedModels: [{ provider: "openai", modelId: "gpt-5" }],
      toolNames: ["read"],
      permissionMode: "confirm",
      thinkingLevel: null,
    });

    expect(h5ConfigEquals(base, { ...base })).toBe(true);
    expect(h5ConfigEquals(base, { ...base, slug: "other" })).toBe(false);
    expect(h5ConfigEquals(base, { ...base, toolNames: ["bash"] })).toBe(false);
    expect(h5ConfigEquals(base, { ...base, allowedModels: null })).toBe(false);
  });
});
