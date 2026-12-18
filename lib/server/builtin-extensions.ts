import {
  createCodemodeExtension,
  createToolSearchExtension,
  type ExtensionAPI,
  type ExtensionFactory,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export type RegisteredToolDefinition = ToolDefinition & { defaultActive?: boolean };

const CODEMODE_TOOL_NAME = "codemode";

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

export function builtinExtensionFactories(): ExtensionFactory[] {
  return [withCodemodeDescription(createCodemodeExtension()), createToolSearchExtension()];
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
