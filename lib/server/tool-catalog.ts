import {
  createEditToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { isDeclarableTool } from "../shared/tool-selection";
import { readConfig } from "./config";
import { unavailableAgentShellTools } from "../shared/agent-shell-tools";
import { builtinExtensionToolDefinitions } from "./builtin-extensions";
import type { WebToolSource } from "../shared/web-tools";
import { createPiWorkBashTool, createPiWorkPowerShellTool } from "./pi-shell-tools";
import { waitCommandTool } from "./wait-command-tool";
import { subagentTool } from "./subagent-tool";
import { subagentWebTools } from "./web-tools";
import { buildAskUserQuestionsTool } from "./ask-user-questions-tool";
import { celebrateTool } from "./celebrate-tool";
import { piWorkUiTool } from "./pi-work-ui-tool";
import { piWorkCallTool } from "./self-tools/pi-work-call";

export interface CatalogTool {
  name: string;
  description: string;
  parameters?: unknown;
  active: boolean;
  exposure?: string;
}

interface NamedToolDefinition {
  name: string;
  description?: string;
  parameters?: unknown;
  exposure?: string;
}

function catalogEntry(tool: NamedToolDefinition): CatalogTool {
  return {
    name: tool.name,
    description: tool.description ?? "",
    active: true,
    ...(tool.parameters !== undefined ? { parameters: tool.parameters } : {}),
    ...(tool.exposure !== undefined ? { exposure: tool.exposure } : {}),
  };
}

function probeTools(cwd: string, source: WebToolSource, visualRepliesEnabled: boolean): NamedToolDefinition[] {
  const unavailable = new Set(unavailableAgentShellTools(process.platform));
  return [
    createReadToolDefinition(cwd),
    createEditToolDefinition(cwd),
    createWriteToolDefinition(cwd),
    createPiWorkBashTool(cwd),
    createPiWorkPowerShellTool(cwd),
    waitCommandTool,
    ...(source === "subagent" ? [] : [subagentTool]),
    ...subagentWebTools(source),
    ...buildAskUserQuestionsTool({ source }),
    celebrateTool,
    piWorkCallTool,
    ...builtinExtensionToolDefinitions(),
    ...(visualRepliesEnabled ? [piWorkUiTool] : []),
  ].filter((tool) => !unavailable.has(tool.name));
}

export function listDeclarableTools(input: {
  cwd: string;
  source: WebToolSource;
  visualRepliesEnabled?: boolean;
}): CatalogTool[] {
  const visualRepliesEnabled = input.visualRepliesEnabled ?? readConfig().visual_replies.enabled;
  return probeTools(input.cwd, input.source, visualRepliesEnabled).filter(isDeclarableTool).map(catalogEntry);
}
