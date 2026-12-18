import {
  createCodemodeExtension,
  createToolSearchExtension,
  type ExtensionAPI,
  type ExtensionFactory,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";

export type RegisteredToolDefinition = ToolDefinition & { defaultActive?: boolean };

export function builtinExtensionFactories(): ExtensionFactory[] {
  return [createCodemodeExtension(), createToolSearchExtension()];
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
