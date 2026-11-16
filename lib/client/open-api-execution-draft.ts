import type {
  OpenApiExecutionConfig,
} from "@/lib/shared/open-api-execution-config";
import type { BackgroundPermissionMode } from "@/lib/shared/permission-mode";
import type { ToolSelection } from "@/lib/shared/types";
import type { ExecutionModelValue } from "@/components/execution-config/ExecutionConfigControls";

export interface OpenApiExecutionDraft {
  execution: ExecutionModelValue;
  toolSelection: ToolSelection;
  permissionMode: BackgroundPermissionMode;
}

export function draftFromConfig(config: OpenApiExecutionConfig): OpenApiExecutionDraft {
  return {
    execution: {
      provider: config.model?.provider ?? null,
      modelId: config.model?.modelId ?? null,
      thinkingLevel: config.thinkingLevel,
    },
    toolSelection: config.toolNames ?? "all",
    permissionMode: config.permissionMode,
  };
}

export function configFromDraft(draft: OpenApiExecutionDraft): OpenApiExecutionConfig {
  const { provider, modelId, thinkingLevel } = draft.execution;
  return {
    model: provider && modelId ? { provider, modelId } : null,
    toolNames: draft.toolSelection === "all" ? null : draft.toolSelection,
    permissionMode: draft.permissionMode,
    thinkingLevel,
  };
}
