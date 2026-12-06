export const PI_WORK_UI_TOOL_NAME = "pi-work_ui";

export const PI_WORK_UI_RENDER_ACTION = "render";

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
