import { THINKING_LEVEL_ORDER } from "./thinking-level-utils";
import { sameSandboxPolicy, type SandboxPolicy } from "./sandbox-policy";

export type OpenApiExecutionConfig = {
  model: { provider: string; modelId: string } | null;
  toolNames: string[] | null;
  sandboxPolicy: SandboxPolicy;
  thinkingLevel: string | null;
};

export const DEFAULT_OPEN_API_EXECUTION_CONFIG: OpenApiExecutionConfig = {
  model: null,
  toolNames: null,
  sandboxPolicy: { mode: "full-access", approval: "never" },
  thinkingLevel: null,
};

export const OPEN_API_THINKING_LEVELS = THINKING_LEVEL_ORDER;

function toolNamesEqual(a: string[] | null, b: string[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((name, i) => name === b[i]);
}

export function openApiExecutionConfigEquals(
  a: OpenApiExecutionConfig,
  b: OpenApiExecutionConfig,
): boolean {
  const modelEquals =
    a.model === null || b.model === null
      ? a.model === b.model
      : a.model.provider === b.model.provider && a.model.modelId === b.model.modelId;
  return (
    modelEquals &&
    toolNamesEqual(a.toolNames, b.toolNames) &&
    sameSandboxPolicy(a.sandboxPolicy, b.sandboxPolicy) &&
    a.thinkingLevel === b.thinkingLevel
  );
}

export type OpenApiConfiguredProject = {
  cwd: string;
  enabled: boolean;
};
