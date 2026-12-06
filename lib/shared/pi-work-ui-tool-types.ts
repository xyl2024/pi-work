export const PI_WORK_UI_TOOL_NAME = "pi-work_ui";

export const PI_WORK_UI_LIST_ACTION = "list";
export const PI_WORK_UI_SEARCH_ACTION = "search";
export const PI_WORK_UI_GET_SCHEMA_ACTION = "get_schema";
export const PI_WORK_UI_RENDER_ACTION = "render";

export const PI_WORK_UI_ACTIONS = [
  PI_WORK_UI_LIST_ACTION,
  PI_WORK_UI_SEARCH_ACTION,
  PI_WORK_UI_GET_SCHEMA_ACTION,
  PI_WORK_UI_RENDER_ACTION,
] as const;

export type PiWorkUiAction = (typeof PI_WORK_UI_ACTIONS)[number];

export interface PiWorkUiToolDetails {
  action: PiWorkUiAction;
  bytes?: number;
  error?: string;
}

function inputRecord(input: unknown): Record<string, unknown> | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  return input as Record<string, unknown>;
}

export function readPiWorkUiRenderProgram(toolName: unknown, input: unknown): string | null {
  if (toolName !== PI_WORK_UI_TOOL_NAME) return null;
  const record = inputRecord(input);
  if (record?.action !== PI_WORK_UI_RENDER_ACTION) return null;
  return typeof record.ui === "string" ? record.ui : null;
}
