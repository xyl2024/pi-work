import { DEFAULT_CWD_TOOL_NAMES } from "./tool-selection";
import {
  DEFAULT_SANDBOX_POLICY,
  readSandboxPolicyField,
  SANDBOX_POLICY_FIELD_SHAPE,
  parseSandboxPolicyInput,
  sameSandboxPolicy,
  type SandboxPolicy,
} from "./sandbox-policy";
import { THINKING_LEVEL_ORDER } from "./thinking-level-utils";

export type ModelRef = { provider: string; modelId: string };

export type H5Config = {
  enabled: boolean;
  slug: string | null;
  allowedModels: ModelRef[] | null;
  toolNames: string[];
  sandboxPolicy: SandboxPolicy;
  thinkingLevel: string | null;
};

export const DEFAULT_H5_CONFIG: H5Config = defaultH5Config();

export function defaultH5Config(): H5Config {
  return {
    enabled: false,
    slug: null,
    allowedModels: null,
    toolNames: [...DEFAULT_CWD_TOOL_NAMES],
    sandboxPolicy: { ...DEFAULT_SANDBOX_POLICY },
    thinkingLevel: null,
  };
}

export type H5ModelOption = ModelRef & { name: string };

export class H5ConfigValidationError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = "H5ConfigValidationError";
    this.field = field;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeModelRef(raw: unknown, index: number): ModelRef {
  if (!isRecord(raw)) {
    throw new H5ConfigValidationError("allowedModels", `allowedModels[${index}] must be an object`);
  }
  const provider = typeof raw.provider === "string" ? raw.provider.trim() : "";
  const modelId = typeof raw.modelId === "string" ? raw.modelId.trim() : "";
  if (!provider || !modelId) {
    throw new H5ConfigValidationError(
      "allowedModels",
      `allowedModels[${index}] requires both provider and modelId`,
    );
  }
  return { provider, modelId };
}

export function normalizeAllowedModels(raw: unknown): ModelRef[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw new H5ConfigValidationError("allowedModels", "allowedModels must be an array or null");
  }
  if (raw.length === 0) {
    throw new H5ConfigValidationError("allowedModels", "allowedModels must not be empty");
  }
  return raw.map(normalizeModelRef);
}

function normalizeToolNames(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [...DEFAULT_CWD_TOOL_NAMES];
  return validateToolNames(raw);
}

function validateToolNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    throw new H5ConfigValidationError("toolNames", "toolNames must be an array of strings");
  }
  if (raw.length === 0) {
    throw new H5ConfigValidationError("toolNames", "toolNames must not be empty");
  }
  const names: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string" || !entry.trim()) {
      throw new H5ConfigValidationError("toolNames", "toolNames must be an array of strings");
    }
    names.push(entry.trim());
  }
  return names;
}

function normalizeSandboxPolicy(raw: Record<string, unknown>): SandboxPolicy {
  const field = readSandboxPolicyField(raw);
  if (field === undefined || field === null) return { ...DEFAULT_H5_CONFIG.sandboxPolicy };
  const policy = parseSandboxPolicyInput(field);
  if (!policy) {
    throw new H5ConfigValidationError(
      "sandboxPolicy",
      `sandboxPolicy must be ${SANDBOX_POLICY_FIELD_SHAPE}`,
    );
  }
  return policy;
}

function normalizeThinkingLevel(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !(THINKING_LEVEL_ORDER as readonly string[]).includes(raw)) {
    throw new H5ConfigValidationError(
      "thinkingLevel",
      `thinkingLevel must be one of: ${THINKING_LEVEL_ORDER.join(", ")}`,
    );
  }
  return raw;
}

function normalizeSlug(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const slug = raw.trim();
  return slug || null;
}

function buildH5Config(values: Record<string, unknown>, toolNames: string[]): H5Config {
  return {
    enabled: values.enabled === true,
    slug: normalizeSlug(values.slug),
    allowedModels: normalizeAllowedModels(values.allowedModels),
    toolNames,
    sandboxPolicy: normalizeSandboxPolicy(values),
    thinkingLevel: normalizeThinkingLevel(values.thinkingLevel),
  };
}

export function normalizeH5Config(values: unknown): H5Config {
  if (!isRecord(values)) return defaultH5Config();
  return buildH5Config(values, normalizeToolNames(values.toolNames));
}

export function validateH5ConfigInput(values: unknown): H5Config {
  if (!isRecord(values)) {
    throw new H5ConfigValidationError("config", "config must be an object");
  }
  return buildH5Config(values, validateToolNames(values.toolNames));
}

export function modelRefsEqual(a: ModelRef[] | null, b: ModelRef[] | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.length !== b.length) return false;
  return a.every((entry, i) => entry.provider === b[i].provider && entry.modelId === b[i].modelId);
}

function modelKey(model: ModelRef): string {
  return `${model.provider}:${model.modelId}`;
}

export function isModelAllowed(allowed: ModelRef[] | null, model: ModelRef): boolean {
  if (allowed === null) return true;
  return allowed.some((entry) => modelKey(entry) === modelKey(model));
}

export type H5ConfigProblem = "allowedModels" | "toolNames";

export function h5ConfigProblem(config: H5Config): H5ConfigProblem | null {
  if (config.allowedModels !== null && config.allowedModels.length === 0) return "allowedModels";
  if (config.toolNames.length === 0) return "toolNames";
  return null;
}

export function selectAllowedModels<T extends ModelRef>(
  models: readonly T[],
  allowed: ModelRef[] | null,
): T[] {
  if (allowed === null) return [...models];
  const keys = new Set(allowed.map(modelKey));
  return models.filter((model) => keys.has(modelKey(model)));
}

export function h5CapabilityEquals(a: H5Config, b: H5Config): boolean {
  return (
    modelRefsEqual(a.allowedModels, b.allowedModels) &&
    a.toolNames.length === b.toolNames.length &&
    a.toolNames.every((name, i) => name === b.toolNames[i]) &&
    sameSandboxPolicy(a.sandboxPolicy, b.sandboxPolicy) &&
    a.thinkingLevel === b.thinkingLevel
  );
}

export function h5ConfigEquals(a: H5Config, b: H5Config): boolean {
  return a.enabled === b.enabled && a.slug === b.slug && h5CapabilityEquals(a, b);
}
