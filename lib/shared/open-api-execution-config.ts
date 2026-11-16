import { THINKING_LEVEL_ORDER } from "./thinking-level-utils";
import type { BackgroundPermissionMode } from "./permission-mode";

export type OpenApiExecutionConfig = {
  model: { provider: string; modelId: string } | null;
  toolNames: string[] | null;
  permissionMode: BackgroundPermissionMode;
  thinkingLevel: string | null;
};

export const DEFAULT_OPEN_API_EXECUTION_CONFIG: OpenApiExecutionConfig = {
  model: null,
  toolNames: null,
  permissionMode: "full_access",
  thinkingLevel: null,
};

export const OPEN_API_THINKING_LEVELS = THINKING_LEVEL_ORDER;

export type OpenApiConfiguredProject = {
  cwd: string;
  enabled: boolean;
};
