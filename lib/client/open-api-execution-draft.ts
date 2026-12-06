import type {
  OpenApiExecutionConfig,
} from "@/lib/shared/open-api-execution-config";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { ToolSelection } from "@/lib/shared/types";
import type { ExecutionModelValue } from "@/components/execution-config/ExecutionConfigControls";

export interface OpenApiExecutionDraft {
  execution: ExecutionModelValue;
  toolSelection: ToolSelection;
  sandboxPolicy: SandboxPolicy;
}

export function draftFromConfig(config: OpenApiExecutionConfig): OpenApiExecutionDraft {
  return {
    execution: {
      provider: config.model?.provider ?? null,
      modelId: config.model?.modelId ?? null,
      thinkingLevel: config.thinkingLevel,
    },
    toolSelection: config.toolNames ?? "all",
    sandboxPolicy: config.sandboxPolicy,
  };
}

export function configFromDraft(draft: OpenApiExecutionDraft): OpenApiExecutionConfig {
  const { provider, modelId, thinkingLevel } = draft.execution;
  return {
    model: provider && modelId ? { provider, modelId } : null,
    toolNames: draft.toolSelection === "all" ? null : draft.toolSelection,
    sandboxPolicy: draft.sandboxPolicy,
    thinkingLevel,
  };
}
