import { Type } from "typebox";
import { defineTool } from "@earendil-works/pi-coding-agent";
import {
  getPiWorkUiComponentSchemas,
  listPiWorkUiComponents,
  PI_WORK_UI_COMPONENT_COUNT,
  PI_WORK_UI_SCHEMA_NAME_LIMIT,
} from "@/lib/shared/pi-work-ui-catalog";
import {
  formatPiWorkUiRenderErrors,
  PI_WORK_UI_RENDER_MAX_BYTES,
  validatePiWorkUiProgram,
} from "@/lib/shared/pi-work-ui-catalog/validate";
import {
  PI_WORK_UI_ACTIONS,
  PI_WORK_UI_GET_SCHEMA_ACTION,
  PI_WORK_UI_LIST_ACTION,
  PI_WORK_UI_RENDER_ACTION,
  PI_WORK_UI_TOOL_NAME,
  type PiWorkUiAction,
  type PiWorkUiToolDetails,
} from "@/lib/shared/pi-work-ui-tool-types";

const ACTION_DESCRIPTION = [
  `'${PI_WORK_UI_LIST_ACTION}' lists all ${PI_WORK_UI_COMPONENT_COUNT} component names by group.`,
  `'${PI_WORK_UI_GET_SCHEMA_ACTION}' returns full signatures for up to ${PI_WORK_UI_SCHEMA_NAME_LIMIT} names.`,
  `'${PI_WORK_UI_RENDER_ACTION}' submits an OpenUI Lang program and shows it to the user as a card.`,
].join(" ");

const PiWorkUiParams = Type.Object(
  {
    action: Type.Union(
      PI_WORK_UI_ACTIONS.map((action) => Type.Literal(action)),
      { description: ACTION_DESCRIPTION },
    ),
    names: Type.Optional(
      Type.Array(Type.String(), {
        description: `get_schema only: component names, at most ${PI_WORK_UI_SCHEMA_NAME_LIMIT} per call.`,
      }),
    ),
    ui: Type.Optional(
      Type.String({
        description: `render only: the OpenUI Lang program. Define \`root\` with a Stack, keep it under ${PI_WORK_UI_RENDER_MAX_BYTES} bytes.`,
      }),
    ),
  },
  { additionalProperties: false },
);

type PiWorkUiResult = {
  content: { type: "text"; text: string }[];
  details: PiWorkUiToolDetails;
  isError?: boolean;
};

function textResult(action: PiWorkUiAction, text: string): PiWorkUiResult {
  return { content: [{ type: "text", text }], details: { action } };
}

function errorResult(action: PiWorkUiAction, message: string): PiWorkUiResult {
  return {
    content: [{ type: "text", text: `Error: ${message}` }],
    details: { action, error: message },
    isError: true,
  };
}

function renderResult(params: { ui?: string }): PiWorkUiResult {
  const program = typeof params.ui === "string" ? params.ui : "";
  if (program.trim() === "") {
    return errorResult(
      PI_WORK_UI_RENDER_ACTION,
      `Missing \`ui\`: pass the OpenUI Lang program to render, with a \`root = Stack([...])\` statement. Run list first if you do not know the component names.`,
    );
  }

  const validation = validatePiWorkUiProgram(program);
  if (!validation.ok) {
    return errorResult(PI_WORK_UI_RENDER_ACTION, formatPiWorkUiRenderErrors(validation.errors));
  }

  return {
    content: [
      {
        type: "text",
        text: `Accepted: ${validation.bytes} bytes. The card is rendering in the conversation now.`,
      },
    ],
    details: { action: PI_WORK_UI_RENDER_ACTION, bytes: validation.bytes },
  };
}

export const piWorkUiTool = defineTool<typeof PiWorkUiParams, PiWorkUiToolDetails>({
  name: PI_WORK_UI_TOOL_NAME,
  label: "Pi Work UI",
  description: [
    "Render a visual reply (a chart, a card, a group of images) in the conversation as an OpenUI Lang card.",
    `Call '${PI_WORK_UI_LIST_ACTION}' once per session to see the ${PI_WORK_UI_COMPONENT_COUNT} available components, '${PI_WORK_UI_GET_SCHEMA_ACTION}' to read their signatures, then '${PI_WORK_UI_RENDER_ACTION}' with the program.`,
    "A rejected render returns the validation errors so you can fix the program and submit it again.",
    "Search terms: visual reply, chart, diagram, card, image, render, 可视化, 图表, 卡片, 绘图.",
  ].join(" "),
  parameters: PiWorkUiParams,
  exposure: "deferred",
  executionMode: "sequential",
  promptSnippet:
    "Draw a card or a chart in the conversation: list the components, read the schema you need, then render an OpenUI Lang program.",
  promptGuidelines: [
    "Call pi_work_ui list once at the start of the session before the first card; after that, get_schema is usually enough.",
    "If render returns validation errors, fix the program and call render again instead of describing the failure in your reply.",
  ],
  async execute(_toolCallId, params) {
    switch (params.action) {
      case PI_WORK_UI_LIST_ACTION:
        return textResult(PI_WORK_UI_LIST_ACTION, listPiWorkUiComponents());
      case PI_WORK_UI_GET_SCHEMA_ACTION:
        return textResult(PI_WORK_UI_GET_SCHEMA_ACTION, getPiWorkUiComponentSchemas(params.names ?? []));
      default:
        return renderResult(params);
    }
  },
});
