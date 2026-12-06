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

export const PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK = `## Visual replies (pi-work_ui)

- When a real answer fits a chart, table, form or card, call the \`pi-work_ui\` tool instead of writing markup into the reply; plain conversation stays plain text.
- Before the first card of a session, call \`pi-work_ui\` once with \`action: "list"\` to see every component by group. Then work card by card: \`search\` for a keyword, \`get_schema\` for the signatures of the names you picked, \`render\` to submit.
- \`render\` takes OpenUI Lang, not JSON: \`root = Stack([TextContent("headline"), table])\`, one statement per component, with \`root\` as a \`Stack\`.
- Prefer one card that says it whole over several small cards, and do not repeat in prose what the card already shows.
- If \`render\` returns an error, read it, fix the program and call \`render\` again in the same turn. Never stop to ask the user about it.
- A successful \`render\` returns one line of confirmation. Do not paste the program back into the reply.`;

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
