import { parseSandboxPolicy } from "../shared/sandbox-policy";
import {
  LEGACY_SPAWN_SUBAGENT_TOOL_NAME,
  SUBAGENT_THINKING_LEVELS,
  SUBAGENT_TOOL_NAME,
  type SubagentTaskConfigSnapshot,
  type SubagentThinkingLevel,
} from "../shared/subagent";
import type { StartRpcSessionOptions } from "./rpc-manager";
import { getSubagentSessionConfigSnapshot } from "./subagent-store";

export const LEGACY_SUBAGENT_SYSTEM_PROMPT =
  "You are continuing a subagent session started earlier. Its original creation-time instructions are not available;" +
  " follow the current task input and stay within your assigned tool set.";

export class SubagentConfigRestoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SubagentConfigRestoreError";
  }
}

export function restrictSubagentTools(tools: readonly string[]): string[] {
  return tools.filter((tool) => tool !== SUBAGENT_TOOL_NAME && tool !== LEGACY_SPAWN_SUBAGENT_TOOL_NAME);
}

function isThinkingLevel(value: unknown): value is SubagentThinkingLevel {
  return typeof value === "string" && (SUBAGENT_THINKING_LEVELS as readonly string[]).includes(value);
}

export function parseSubagentConfigSnapshot(json: string | null | undefined): SubagentTaskConfigSnapshot | null {
  if (!json) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const model = raw.model as { provider?: unknown; modelId?: unknown } | null | undefined;
  const prompt = raw.systemPrompt as { kind?: unknown; text?: unknown } | null | undefined;
  if (
    typeof raw.subagentName !== "string" ||
    raw.subagentName.length === 0 ||
    typeof raw.cwd !== "string" ||
    raw.cwd.length === 0 ||
    !model ||
    typeof model.provider !== "string" ||
    typeof model.modelId !== "string" ||
    !isThinkingLevel(raw.thinkingLevel) ||
    !Array.isArray(raw.tools) ||
    !raw.tools.every((tool) => typeof tool === "string") ||
    !prompt ||
    (prompt.kind !== "override" && prompt.kind !== "prefix") ||
    typeof prompt.text !== "string" ||
    typeof raw.timeoutMs !== "number" ||
    !Number.isFinite(raw.timeoutMs) ||
    raw.timeoutMs <= 0
  ) {
    return null;
  }
  return {
    subagentName: raw.subagentName,
    cwd: raw.cwd,
    model: { provider: model.provider, modelId: model.modelId },
    thinkingLevel: raw.thinkingLevel,
    sandboxPolicy: parseSandboxPolicy(raw.sandboxPolicy ?? raw.permissionMode),
    tools: restrictSubagentTools(raw.tools as string[]),
    systemPrompt: { kind: prompt.kind, text: prompt.text },
    timeoutMs: raw.timeoutMs,
  };
}

export function refuseLegacySubagentRestore(childSessionId: string): never {
  throw new SubagentConfigRestoreError(
    `The subagent session "${childSessionId}" has no configuration snapshot and its recorded tool selection is no` +
      " longer read, so the restricted tool set it was created with cannot be recovered." +
      " Refusing to reopen it with today's defaults; start a new task instead.",
  );
}

export function resolveSubagentChildConfig(input: {
  parentSessionId: string;
  childSessionId: string;
  subagentName: string;
}): SubagentTaskConfigSnapshot {
  const snapshot = parseSubagentConfigSnapshot(
    getSubagentSessionConfigSnapshot(input.parentSessionId, input.childSessionId),
  );
  if (!snapshot) refuseLegacySubagentRestore(input.childSessionId);
  return snapshot;
}

export function tryResolveSubagentChildConfig(input: {
  parentSessionId: string;
  childSessionId: string;
  subagentName: string;
}): SubagentTaskConfigSnapshot | null {
  try {
    return resolveSubagentChildConfig(input);
  } catch (error) {
    if (error instanceof SubagentConfigRestoreError) return null;
    throw error;
  }
}

export function subagentChildSessionStartOptions(
  config: SubagentTaskConfigSnapshot,
  parentSessionId: string,
): StartRpcSessionOptions {
  const tools = restrictSubagentTools(config.tools);
  return {
    model: config.model,
    thinkingLevel: config.thinkingLevel,
    sandboxPolicy: config.sandboxPolicy,
    allowedToolNames: tools,
    ...(config.systemPrompt.kind === "override"
      ? { systemPromptOverride: config.systemPrompt.text }
      : { systemPromptPrefix: config.systemPrompt.text }),
    stripDefaultSystemPromptSections: true,
    parentSessionId,
  };
}
