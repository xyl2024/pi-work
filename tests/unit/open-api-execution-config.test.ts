import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SchedulerValidationError, validateExecutionConfig } from "@/lib/server/scheduler/store";
import { DEFAULT_OPEN_API_EXECUTION_CONFIG } from "@/lib/shared/open-api-execution-config";
import {
  readOpenApiExecutionConfig,
  saveOpenApiExecutionConfig,
} from "@/lib/server/open-api/credentials";
import { dataPath } from "@/lib/server/data-dir";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "open-api-exec-config-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

const CWD = "/home/me/project";

describe("validateExecutionConfig", () => {
  it("accepts a full config and keeps null for absent optional fields", () => {
    expect(
      validateExecutionConfig({
        model: { provider: "openai", modelId: "gpt-5" },
        toolNames: ["read", "bash"],
        sandboxPolicy: { mode: "workspace-write", approval: "ask" },
        thinkingLevel: "high",
      }),
    ).toEqual({
      provider: "openai",
      modelId: "gpt-5",
      toolNames: ["read", "bash"],
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      thinkingLevel: "high",
    });
  });

  it("rejects a model with only one of provider or modelId", () => {
    expect(() => validateExecutionConfig({ model: { provider: "openai" } })).toThrow(
      SchedulerValidationError,
    );
    expect(() => validateExecutionConfig({ model: { modelId: "gpt-5" } })).toThrow(
      SchedulerValidationError,
    );
  });

  it("reads a legacy permissionMode value as the policy it stood for", () => {
    expect(validateExecutionConfig({ permissionMode: "auto_deny" }).sandboxPolicy).toEqual({
      mode: "workspace-write",
      approval: "ask",
    });
    expect(validateExecutionConfig({ permissionMode: "full_access" }).sandboxPolicy).toEqual({
      mode: "full-access",
      approval: "never",
    });
  });

  it("rejects a policy that is not a sandbox mode plus an approval", () => {
    expect(() => validateExecutionConfig({ sandboxPolicy: { mode: "yolo", approval: "ask" } })).toThrow(
      SchedulerValidationError,
    );
    expect(() => validateExecutionConfig({ permissionMode: "yolo" })).toThrow(
      SchedulerValidationError,
    );
  });

  it("rejects non-array toolNames", () => {
    expect(() => validateExecutionConfig({ toolNames: "read" })).toThrow(SchedulerValidationError);
  });

  it("rejects a non-object config", () => {
    expect(() => validateExecutionConfig("nope")).toThrow(SchedulerValidationError);
  });
});

describe("open api execution config storage", () => {
  it("returns the default config for a cwd without an entry", () => {
    expect(readOpenApiExecutionConfig(CWD)).toEqual(DEFAULT_OPEN_API_EXECUTION_CONFIG);
    expect(DEFAULT_OPEN_API_EXECUTION_CONFIG).toEqual({
      model: null,
      toolNames: null,
      sandboxPolicy: { mode: "full-access", approval: "never" },
      thinkingLevel: null,
    });
  });

  it("saves a valid config, persists it, and defaults a new config to full access without asking", () => {
    const { config } = saveOpenApiExecutionConfig(CWD, {
      model: { provider: "anthropic", modelId: "claude" },
      toolNames: ["read"],
      thinkingLevel: "low",
    });
    expect(config).toEqual({
      model: { provider: "anthropic", modelId: "claude" },
      toolNames: ["read"],
      sandboxPolicy: { mode: "full-access", approval: "never" },
      thinkingLevel: "low",
    });
    expect(readOpenApiExecutionConfig(CWD)).toEqual(config);
    const store = JSON.parse(readFileSync(dataPath("open-api-tokens.json"), "utf8"));
    expect(store[CWD].api.executionConfig).toEqual(config);
  });

  it("throws a validation error with the field message for an illegal value", () => {
    expect(() => saveOpenApiExecutionConfig(CWD, { sandboxPolicy: "yolo" as never })).toThrow(
      /sandboxPolicy/,
    );
    expect(() => saveOpenApiExecutionConfig(CWD, { thinkingLevel: "louder" })).toThrow(
      /thinkingLevel/,
    );
    expect(readOpenApiExecutionConfig(CWD)).toEqual(DEFAULT_OPEN_API_EXECUTION_CONFIG);
  });

  it("writes only the new shape to the sidecar", () => {
    saveOpenApiExecutionConfig(CWD, {
      sandboxPolicy: { mode: "read-only", approval: "ask" },
    });
    const store = JSON.parse(readFileSync(dataPath("open-api-tokens.json"), "utf8"));
    expect(store[CWD].api.executionConfig.sandboxPolicy).toEqual({
      mode: "read-only",
      approval: "ask",
    });
    expect(store[CWD].api.executionConfig.permissionMode).toBeUndefined();
  });

  it("preserves token and enabled state when saving a config", () => {
    saveOpenApiExecutionConfig(CWD, {});
    const store = JSON.parse(readFileSync(dataPath("open-api-tokens.json"), "utf8"));
    expect(store[CWD].enabled).toBe(false);
    expect(typeof store[CWD].token).toBe("string");
  });
});
