import { defaultH5Config, normalizeH5Config, type H5Config } from "./h5-config";
import { DEFAULT_OPEN_API_EXECUTION_CONFIG, type OpenApiExecutionConfig } from "./open-api-execution-config";
import { migrateToolNames } from "./subagent";
import { readSandboxPolicyChoice } from "./sandbox-policy";
import { THINKING_LEVEL_ORDER } from "./thinking-level-utils";

export type OpenManagementEntryApi = {
  enabled: boolean;
  executionConfig: OpenApiExecutionConfig;
};

export type OpenManagementEntry = {
  enabled: boolean;
  token: string;
  api: OpenManagementEntryApi;
  h5: H5Config;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeExecutionConfig(raw: unknown): OpenApiExecutionConfig {
  if (!isRecord(raw)) return { ...DEFAULT_OPEN_API_EXECUTION_CONFIG };
  const model =
    isRecord(raw.model) &&
    typeof raw.model.provider === "string" &&
    typeof raw.model.modelId === "string" &&
    raw.model.provider &&
    raw.model.modelId
      ? { provider: raw.model.provider, modelId: raw.model.modelId }
      : null;
  const toolNames =
    Array.isArray(raw.toolNames) && raw.toolNames.every((name) => typeof name === "string")
      ? migrateToolNames(raw.toolNames as string[])
      : null;
  const policyRead = readSandboxPolicyChoice(raw);
  const sandboxPolicy =
    policyRead.kind === "ok" ? policyRead.policy : { ...DEFAULT_OPEN_API_EXECUTION_CONFIG.sandboxPolicy };
  const thinkingLevel =
    typeof raw.thinkingLevel === "string" && (THINKING_LEVEL_ORDER as readonly string[]).includes(raw.thinkingLevel)
      ? raw.thinkingLevel
      : null;
  return { model, toolNames, sandboxPolicy, thinkingLevel };
}

function normalizeH5(raw: unknown): H5Config {
  if (!isRecord(raw)) return defaultH5Config();
  try {
    return normalizeH5Config(raw);
  } catch {
    return defaultH5Config();
  }
}

export function normalizeOpenManagementEntry(cwd: string, raw: unknown): OpenManagementEntry {
  const value = isRecord(raw) ? raw : {};
  const token = typeof value.token === "string" ? value.token : "";
  const enabled = value.enabled === true;
  const api = isRecord(value.api)
    ? {
        enabled: value.api.enabled === true,
        executionConfig: normalizeExecutionConfig(value.api.executionConfig),
      }
    : {
        enabled,
        executionConfig: normalizeExecutionConfig(value.executionConfig),
      };
  return { enabled, token, api, h5: normalizeH5(value.h5) };
}

export function openManagementEntryToStorage(entry: OpenManagementEntry): unknown {
  return {
    enabled: entry.enabled,
    token: entry.token,
    api: {
      enabled: entry.api.enabled,
      executionConfig: { ...entry.api.executionConfig },
    },
    h5: { ...entry.h5, allowedModels: entry.h5.allowedModels?.map((model) => ({ ...model })) ?? null },
  };
}
