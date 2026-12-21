import type { ChannelRecord } from "./channels/types";
import { isSandboxPolicy, sameSandboxPolicy, type SandboxPolicy, type SandboxPolicyOption } from "./sandbox-policy";
import {
  pickHighestAvailableThinkingLevel,
  THINKING_LEVEL_ORDER,
  type ThinkingLevelOption,
} from "./thinking-level-utils";
import { migrateToolNames } from "./subagent";
import type { ToolSelection } from "./types";

export type ChannelExecutionField = "model" | "thinkingLevel" | "toolNames" | "sandboxPolicy";

export interface ChannelExecutionConfig {
  workspaceId: string | null;
  modelProvider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
  toolNames: ToolSelection;
  sandboxPolicy: SandboxPolicy;
}

export const CHANNEL_AUTO_DENY_SANDBOX: SandboxPolicy = { mode: "workspace-write", approval: "never" };

export const CHANNEL_SANDBOX_OPTIONS: readonly SandboxPolicyOption[] = [
  { value: { mode: "full-access", approval: "never" }, labelKey: "channels.sandboxFullAccess" },
  { value: { mode: "workspace-write", approval: "never" }, labelKey: "channels.sandboxAutoDeny" },
];

export const DEFAULT_CHANNEL_TOOL_NAMES: ToolSelection = "all";

export const DEFAULT_CHANNEL_SANDBOX_POLICY: SandboxPolicy = CHANNEL_AUTO_DENY_SANDBOX;

export function defaultChannelExecutionConfig(): ChannelExecutionConfig {
  return {
    workspaceId: null,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    toolNames: DEFAULT_CHANNEL_TOOL_NAMES,
    sandboxPolicy: { ...DEFAULT_CHANNEL_SANDBOX_POLICY },
  };
}

export function channelExecutionConfigOf(record: ChannelRecord): ChannelExecutionConfig {
  return {
    workspaceId: record.workspaceId,
    modelProvider: record.modelProvider,
    modelId: record.modelId,
    thinkingLevel: record.thinkingLevel,
    toolNames: record.toolNames,
    sandboxPolicy: { mode: record.sandboxPolicy.mode, approval: record.sandboxPolicy.approval },
  };
}

export function parseChannelToolSelection(value: unknown): ToolSelection | null {
  if (value === "all") return "all";
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((name) => typeof name === "string" && name.trim().length > 0)
  ) {
    return migrateToolNames(value as string[]);
  }
  return null;
}

export function readStoredToolSelection(raw: unknown): ToolSelection {
  if (typeof raw !== "string") return DEFAULT_CHANNEL_TOOL_NAMES;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return DEFAULT_CHANNEL_TOOL_NAMES;
  }
  return parseChannelToolSelection(parsed) ?? DEFAULT_CHANNEL_TOOL_NAMES;
}

export function isThinkingLevelOption(value: unknown): value is ThinkingLevelOption {
  return typeof value === "string" && (THINKING_LEVEL_ORDER as readonly string[]).includes(value);
}

export function isChannelSandboxOption(policy: unknown): policy is SandboxPolicy {
  return isSandboxPolicy(policy) && CHANNEL_SANDBOX_OPTIONS.some((option) => sameSandboxPolicy(option.value, policy));
}

export interface ChannelExecutionAvailability {
  models?: readonly { provider: string; id: string }[];
  thinkingLevels?: Record<string, readonly string[]>;
  defaultModel?: { provider: string; modelId: string } | null;
  toolNames?: readonly string[];
}

export interface ChannelExecutionConfigNote {
  field: ChannelExecutionField;
  used: string;
}

export interface ChannelExecutionNormalization {
  effective: ChannelExecutionConfig;
  notes: ChannelExecutionConfigNote[];
}

function present(value: string | null | undefined): string | null {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

function modelKey(provider: string | null, modelId: string | null): string | null {
  return provider && modelId ? `${provider}:${modelId}` : null;
}

function normalizeModel(
  config: ChannelExecutionConfig,
  availability: ChannelExecutionAvailability,
): { provider: string | null; modelId: string | null; note: ChannelExecutionConfigNote | null } {
  const provider = present(config.modelProvider);
  const modelId = present(config.modelId);
  if (!provider || !modelId) return { provider: null, modelId: null, note: null };
  if (!availability.models || availability.models.length === 0) return { provider, modelId, note: null };
  const known = availability.models.some((model) => model.provider === provider && model.id === modelId);
  if (known) return { provider, modelId, note: null };
  const fallback = availability.defaultModel;
  return {
    provider: null,
    modelId: null,
    note: { field: "model", used: fallback ? `${fallback.provider}:${fallback.modelId}` : "" },
  };
}

function normalizeThinkingLevel(
  requested: string | null,
  levels: readonly string[] | undefined,
): { level: string | null; note: ChannelExecutionConfigNote | null } {
  const level = present(requested);
  if (!level) return { level: null, note: null };
  const known = isThinkingLevelOption(level);
  if (!levels || levels.length === 0) {
    return known ? { level, note: null } : { level: null, note: { field: "thinkingLevel", used: "" } };
  }
  if (known && levels.includes(level)) return { level, note: null };
  const highest = pickHighestAvailableThinkingLevel(levels);
  return { level: highest, note: { field: "thinkingLevel", used: highest } };
}

function normalizeToolNames(
  selection: ToolSelection,
  available: readonly string[] | undefined,
): { toolNames: ToolSelection; note: ChannelExecutionConfigNote | null } {
  if (selection === "all" || !available || available.length === 0) return { toolNames: selection, note: null };
  const known = new Set(available);
  const kept = selection.filter((name) => name.endsWith("*") || known.has(name));
  if (kept.length === selection.length) return { toolNames: selection, note: null };
  return { toolNames: kept, note: { field: "toolNames", used: kept.join(", ") } };
}

function normalizeSandbox(policy: SandboxPolicy): {
  sandboxPolicy: SandboxPolicy;
  note: ChannelExecutionConfigNote | null;
} {
  if (isChannelSandboxOption(policy)) {
    return { sandboxPolicy: { mode: policy.mode, approval: policy.approval }, note: null };
  }
  return {
    sandboxPolicy: { ...CHANNEL_AUTO_DENY_SANDBOX },
    note: { field: "sandboxPolicy", used: `${CHANNEL_AUTO_DENY_SANDBOX.mode}/${CHANNEL_AUTO_DENY_SANDBOX.approval}` },
  };
}

export function normalizeChannelExecutionConfig(
  config: ChannelExecutionConfig,
  availability: ChannelExecutionAvailability = {},
): ChannelExecutionNormalization {
  const notes: ChannelExecutionConfigNote[] = [];
  const model = normalizeModel(config, availability);
  if (model.note) notes.push(model.note);
  const resolvedModelKey =
    modelKey(model.provider, model.modelId) ??
    modelKey(availability.defaultModel?.provider ?? null, availability.defaultModel?.modelId ?? null);
  const thinking = normalizeThinkingLevel(
    config.thinkingLevel,
    resolvedModelKey && availability.thinkingLevels ? availability.thinkingLevels[resolvedModelKey] : undefined,
  );
  if (thinking.note) notes.push(thinking.note);
  const tools = normalizeToolNames(config.toolNames, availability.toolNames);
  if (tools.note) notes.push(tools.note);
  const sandbox = normalizeSandbox(config.sandboxPolicy);
  if (sandbox.note) notes.push(sandbox.note);

  return {
    effective: {
      workspaceId: config.workspaceId,
      modelProvider: model.provider,
      modelId: model.modelId,
      thinkingLevel: thinking.level,
      toolNames: tools.toolNames,
      sandboxPolicy: sandbox.sandboxPolicy,
    },
    notes,
  };
}
