import { describe, expect, it } from "vitest";
import { normalizeOpenManagementEntry, openManagementEntryToStorage } from "@/lib/shared/open-management-entry";
import { DEFAULT_H5_CONFIG } from "@/lib/shared/h5-config";
import { DEFAULT_OPEN_API_EXECUTION_CONFIG } from "@/lib/shared/open-api-execution-config";

const CWD = "/home/me/project";

const EXECUTION = {
  model: { provider: "openai", modelId: "gpt-5" },
  toolNames: ["read"],
  sandboxPolicy: { mode: "workspace-write", approval: "ask" } as const,
  thinkingLevel: "high",
};

describe("normalizeOpenManagementEntry", () => {
  it("reads a legacy enabled entry as the gate plus an enabled API channel", () => {
    const entry = normalizeOpenManagementEntry(CWD, {
      token: "owk_legacy",
      enabled: true,
      executionConfig: EXECUTION,
    });

    expect(entry).toEqual({
      enabled: true,
      token: "owk_legacy",
      api: { enabled: true, executionConfig: EXECUTION },
      h5: DEFAULT_H5_CONFIG,
    });
  });

  it("falls back to the default API execution config when the legacy entry has none", () => {
    const entry = normalizeOpenManagementEntry(CWD, { token: "owk_legacy", enabled: true });

    expect(entry.api.executionConfig).toEqual(DEFAULT_OPEN_API_EXECUTION_CONFIG);
  });

  it("reads a legacy closed gate as a closed API channel", () => {
    const entry = normalizeOpenManagementEntry(CWD, {
      token: "owk_legacy",
      enabled: false,
      executionConfig: EXECUTION,
    });

    expect(entry.enabled).toBe(false);
    expect(entry.api.enabled).toBe(false);
  });

  it("reads a legacy open gate as an open API channel", () => {
    const entry = normalizeOpenManagementEntry(CWD, {
      token: "owk_legacy",
      enabled: true,
      executionConfig: EXECUTION,
    });

    expect(entry.enabled).toBe(true);
    expect(entry.api.enabled).toBe(true);
  });

  it("reads a missing gate as closed", () => {
    expect(normalizeOpenManagementEntry(CWD, { token: "owk_legacy" }).enabled).toBe(false);
  });

  it("reads a missing H5 block as the defaults", () => {
    const entry = normalizeOpenManagementEntry(CWD, {
      token: "owk_legacy",
      enabled: true,
      api: { enabled: false, executionConfig: EXECUTION },
    });

    expect(entry.h5).toEqual(DEFAULT_H5_CONFIG);
  });

  it("survives a malformed H5 block by falling back to the defaults", () => {
    const entry = normalizeOpenManagementEntry(CWD, {
      token: "owk_legacy",
      enabled: true,
      h5: { enabled: true, toolNames: [], sandboxPolicy: "yolo" },
    });

    expect(entry.h5).toEqual(DEFAULT_H5_CONFIG);
  });

  it("reads a missing token as empty", () => {
    expect(normalizeOpenManagementEntry(CWD, {}).token).toBe("");
  });

  it("migrates a pre-rename tool name in the execution config", () => {
    const entry = normalizeOpenManagementEntry(CWD, {
      token: "owk_legacy",
      api: { enabled: true, executionConfig: { ...EXECUTION, toolNames: ["read", "spawn_subagent"] } },
    });

    expect(entry.api.executionConfig.toolNames).toEqual(["read", "subagent"]);
  });
});

describe("openManagementEntryToStorage", () => {
  it("round-trips a normalized entry", () => {
    const entry = normalizeOpenManagementEntry(CWD, {
      enabled: true,
      token: "owk_new",
      api: { enabled: false, executionConfig: EXECUTION },
      h5: {
        enabled: true,
        slug: "slug-1",
        allowedModels: [{ provider: "anthropic", modelId: "claude-x" }],
        toolNames: ["read", "bash"],
        sandboxPolicy: { mode: "full-access", approval: "never" },
        thinkingLevel: "low",
      },
    });

    expect(normalizeOpenManagementEntry(CWD, openManagementEntryToStorage(entry))).toEqual(entry);
  });

  it("writes the gate, token, both channels and the H5 fields", () => {
    const entry = normalizeOpenManagementEntry(CWD, {
      enabled: true,
      token: "owk_new",
      h5: { enabled: true, slug: "slug-1" },
    });

    expect(openManagementEntryToStorage(entry)).toEqual({
      enabled: true,
      token: "owk_new",
      api: { enabled: true, executionConfig: DEFAULT_OPEN_API_EXECUTION_CONFIG },
      h5: { ...DEFAULT_H5_CONFIG, enabled: true, slug: "slug-1" },
    });
  });
});
