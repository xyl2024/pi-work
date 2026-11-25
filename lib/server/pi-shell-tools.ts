import {
  createBashToolDefinition,
  createPowerShellToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { BashSpawnContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { sanitizeChildEnv } from "@/lib/server/env-sanitize";

function privateEnv(context: BashSpawnContext): BashSpawnContext {
  return { ...context, env: sanitizeChildEnv(context.env) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShellToolDefinition = ToolDefinition<any, any, any>;

const SHELL_PARAMETERS = Type.Object({
  command: Type.String({ description: "Shell command to execute" }),
  timeout: Type.Optional(
    Type.Number({ description: "Timeout in seconds (optional, no default timeout)" }),
  ),
  description: Type.String({
    description:
      "Clear, concise description of what the command does in active voice, 5-10 words, in the language the user is writing in",
  }),
});

function withDescription(definition: ShellToolDefinition): ShellToolDefinition {
  return { ...definition, parameters: SHELL_PARAMETERS };
}

export function createPiWorkBashTool(cwd: string): ShellToolDefinition {
  return withDescription(createBashToolDefinition(cwd, { spawnHook: privateEnv }));
}

export function createPiWorkPowerShellTool(cwd: string): ShellToolDefinition {
  return withDescription(createPowerShellToolDefinition(cwd, { spawnHook: privateEnv }));
}
