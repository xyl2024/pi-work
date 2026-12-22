import {
  createCodemodeExtension,
  createToolSearchExtension,
  type AgentToolResult,
  type ExtensionAPI,
  type ExtensionFactory,
  type ToolDefinition,
  type ToolLoadout,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { ToolInfo } from "../shared/types";
import { renderToolPromptBody } from "./system-prompt/transcript";
import type { ToolGuidanceOptions } from "./system-prompt/tool-guidance";

export type RegisteredToolDefinition = ToolDefinition & { defaultActive?: boolean };

const CODEMODE_TOOL_NAME = "codemode";
const TOOL_SEARCH_TOOL_NAME = "tool_search";
const DEFAULT_TOOL_SEARCH_GUIDANCE: ToolGuidanceOptions = { visualReplies: false };

const CODEMODE_PARAMETERS = Type.Object({
  code: Type.String({ description: "Raw JavaScript source." }),
  description: Type.String({
    description:
      "Clear, concise description of what the script does in active voice, 5-10 words, in the language the user is writing in",
  }),
});

function interceptToolRegistration(
  factory: ExtensionFactory,
  rewrite: (tool: RegisteredToolDefinition, api: ExtensionAPI) => RegisteredToolDefinition,
): ExtensionFactory {
  return (pi) =>
    factory(
      new Proxy(pi, {
        get(target, property) {
          if (property === "registerTool") {
            return (tool: RegisteredToolDefinition) => target.registerTool(rewrite(tool, target));
          }
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
    );
}

function withCodemodeDescription(factory: ExtensionFactory): ExtensionFactory {
  return interceptToolRegistration(factory, (tool) =>
    tool.name === CODEMODE_TOOL_NAME
      ? {
          ...tool,
          parameters: CODEMODE_PARAMETERS,
          constrainedSampling: { type: "json_schema", strict: "prefer" },
        }
      : tool,
  );
}

function parametersSchemaText(parameters: unknown): string {
  try {
    return JSON.stringify(parameters ?? {}, null, 2) ?? "{}";
  } catch {
    return "{}";
  }
}

function renderLoadedToolSection(name: string, tool: ToolInfo | undefined, guidance: ToolGuidanceOptions): string {
  const blocks = [`## ${name}`];
  const description = tool?.description.trim();
  if (description) blocks.push(description);
  blocks.push(`Parameters:\n\n\`\`\`json\n${parametersSchemaText(tool?.parameters)}\n\`\`\``);
  const promptBody = renderToolPromptBody(name, guidance);
  if (promptBody) blocks.push(`### Tool guidance\n\n${promptBody}`);
  return blocks.join("\n\n");
}

function appendResultText<T extends AgentToolResult<unknown>>(result: T, extra: string): T {
  let appended = false;
  const content = result.content.map((block) => {
    if (appended || block.type !== "text") return block;
    appended = true;
    return { ...block, text: `${block.text}${extra}` };
  });
  if (appended) return { ...result, content };
  return { ...result, content: [...result.content, { type: "text", text: extra.replace(/^\n\n/, "") }] };
}

function appendLoadedToolSections<T extends AgentToolResult<unknown>>(
  result: T,
  tools: readonly ToolInfo[],
  guidance: ToolGuidanceOptions,
): T {
  const details = result.details;
  const loaded =
    typeof details === "object" && details !== null && "loaded" in details
      ? (details as { loaded?: unknown }).loaded
      : undefined;
  if (!Array.isArray(loaded)) return result;
  const names = loaded.filter((name): name is string => typeof name === "string" && name.length > 0);
  if (names.length === 0) return result;
  const registry = new Map(tools.map((tool) => [tool.name, tool]));
  const extra = names.map((name) => renderLoadedToolSection(name, registry.get(name), guidance)).join("\n\n");
  return appendResultText(result, `\n\n${extra}`);
}

function hiddenDeferredDeclarations(loadout: ToolLoadout): readonly string[] {
  return loadout.declared
    .filter((tool) => {
      const exposure = loadout.getExposure(tool.name);
      return exposure === "deferred" || exposure === "codemode";
    })
    .map((tool) => tool.name);
}

function withToolSearchGuidance(factory: ExtensionFactory, guidance: ToolGuidanceOptions): ExtensionFactory {
  return interceptToolRegistration(factory, (tool, api) => {
    if (tool.name !== TOOL_SEARCH_TOOL_NAME) return tool;
    const execute = tool.execute.bind(tool);
    return {
      ...tool,
      prepareLoadout(loadout) {
        const hiddenDeclarations = hiddenDeferredDeclarations(loadout);
        return hiddenDeclarations.length > 0 ? { hiddenDeclarations } : undefined;
      },
      async execute(toolCallId, params, signal, onUpdate, ctx) {
        const result = await execute(toolCallId, params, signal, onUpdate, ctx);
        return appendLoadedToolSections(result, api.getAllTools(), guidance);
      },
    };
  });
}

export function builtinExtensionFactories(
  options: { toolSearchGuidance?: ToolGuidanceOptions } = {},
): ExtensionFactory[] {
  return [
    withCodemodeDescription(createCodemodeExtension()),
    withToolSearchGuidance(createToolSearchExtension(), options.toolSearchGuidance ?? DEFAULT_TOOL_SEARCH_GUIDANCE),
  ];
}

function probeExtensionApi(tools: RegisteredToolDefinition[]): ExtensionAPI {
  const noop = () => {};
  const unsubscribe = () => noop;
  return {
    registerTool: (tool: RegisteredToolDefinition) => {
      tools.push(tool);
    },
    on: unsubscribe,
    registerCommand: noop,
    registerShortcut: noop,
    registerFlag: noop,
    getFlag: () => undefined,
    registerMessageRenderer: noop,
    registerMarkdownTransformer: noop,
    registerEntryRenderer: noop,
    registerToolRenderer: noop,
    sendMessage: noop,
    sendUserMessage: noop,
    appendEntry: noop,
    appendUsage: noop,
    setSessionName: noop,
    getSessionName: () => undefined,
    setLabel: noop,
    getActiveTools: () => [],
    getAllTools: () => [],
    getSettings: () => ({ codemode: {} }),
    setActiveTools: noop,
    getCommands: () => [],
    setModel: async () => false,
    getThinkingLevel: () => "off",
    setThinkingLevel: noop,
    registerProvider: noop,
    unregisterProvider: noop,
    registerMcpServer: noop,
    unregisterMcpServer: noop,
    getMcpServers: () => [],
    registerVirtualModel: noop,
    unregisterVirtualModel: noop,
    events: { on: unsubscribe, off: noop, emit: noop },
  } as unknown as ExtensionAPI;
}

export function builtinExtensionToolDefinitions(): RegisteredToolDefinition[] {
  const tools: RegisteredToolDefinition[] = [];
  const api = probeExtensionApi(tools);
  for (const factory of builtinExtensionFactories()) factory(api);
  return tools;
}
