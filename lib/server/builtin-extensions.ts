import {
  createCodemodeExtension,
  createToolSearchExtension,
  type AgentToolResult,
  type ExtensionAPI,
  type ExtensionFactory,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { ToolInfo } from "../shared/types";
import { renderToolPromptEntry } from "./system-prompt/transcript";
import type { ToolGuidanceOptions } from "./system-prompt/tool-guidance";

export type RegisteredToolDefinition = ToolDefinition & { defaultActive?: boolean };

const CODEMODE_TOOL_NAME = "codemode";
const TOOL_SEARCH_TOOL_NAME = "tool_search";
const DEFAULT_TOOL_SEARCH_GUIDANCE: ToolGuidanceOptions = { visualReplies: true };

const CODEMODE_PARAMETERS = Type.Object({
  code: Type.String({ description: "Raw JavaScript source." }),
  description: Type.String({
    description:
      "Clear, concise description of what the script does in active voice, 5-10 words, in the language the user is writing in",
  }),
});

function withCodemodeDescription(factory: ExtensionFactory): ExtensionFactory {
  return (pi) =>
    factory(
      new Proxy(pi, {
        get(target, property) {
          if (property === "registerTool") {
            return (tool: RegisteredToolDefinition) =>
              target.registerTool(
                tool.name === CODEMODE_TOOL_NAME
                  ? {
                      ...tool,
                      parameters: CODEMODE_PARAMETERS,
                      constrainedSampling: { type: "json_schema", strict: "prefer" },
                    }
                  : tool,
              );
          }
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
    );
}

function parametersSchemaText(parameters: unknown): string {
  try {
    return JSON.stringify(parameters ?? {}, null, 2) ?? "{}";
  } catch {
    return "{}";
  }
}

function renderLoadedToolToolDetails(name: string, tool: ToolInfo | undefined, guidance: ToolGuidanceOptions): string {
  const sections = [`## ${name}`];
  const description = tool?.description.trim();
  if (description) sections.push(description);
  sections.push(`Parameters:\n\n\`\`\`json\n${parametersSchemaText(tool?.parameters)}\n\`\`\``);
  const entry = renderToolPromptEntry(name, guidance, "### Tool guidance");
  if (entry) sections.push(entry);
  return sections.join("\n\n");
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

function appendLoadedToolGuidance<T extends AgentToolResult<unknown>>(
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
  const extra = names.map((name) => renderLoadedToolToolDetails(name, registry.get(name), guidance)).join("\n\n");
  return appendResultText(result, `\n\n${extra}`);
}

function withToolSearchGuidance(factory: ExtensionFactory, guidance: ToolGuidanceOptions): ExtensionFactory {
  return (pi) =>
    factory(
      new Proxy(pi, {
        get(target, property) {
          if (property === "registerTool") {
            return (tool: RegisteredToolDefinition) => {
              if (tool.name !== TOOL_SEARCH_TOOL_NAME) {
                target.registerTool(tool);
                return;
              }
              const execute = tool.execute.bind(tool);
              target.registerTool({
                ...tool,
                async execute(toolCallId, params, signal, onUpdate, ctx) {
                  const result = await execute(toolCallId, params, signal, onUpdate, ctx);
                  return appendLoadedToolGuidance(result, target.getAllTools(), guidance);
                },
              });
            };
          }
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
    );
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
