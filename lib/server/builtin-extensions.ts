import {
  createCodemodeExtension,
  type ExtensionAPI,
  type ExtensionFactory,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";

export type RegisteredToolDefinition = ToolDefinition & { defaultActive?: boolean };

export function builtinExtensionFactories(): ExtensionFactory[] {
  return [createCodemodeExtension()];
}

export function builtinExtensionToolDefinitions(): RegisteredToolDefinition[] {
  const tools: RegisteredToolDefinition[] = [];
  const api = {
    registerTool: (tool: RegisteredToolDefinition) => {
      tools.push(tool);
    },
  } as unknown as ExtensionAPI;
  for (const factory of builtinExtensionFactories()) factory(api);
  return tools;
}
