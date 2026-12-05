import {
  createEditToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import {
  createSandboxedEditOperations,
  createSandboxedReadOperations,
  createSandboxedWriteOperations,
  fsSandboxEnforcement,
  isSandboxDeniedError,
} from "./sandbox/fs";
import { applySandboxReport, sandboxDenialReport } from "./sandbox/outcome";
import type { ResolvedSandboxPolicy } from "./sandbox/policy";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FsToolDefinition = ToolDefinition<any, any, any>;

type PolicyReader = () => ResolvedSandboxPolicy;

function fenced(tool: FsToolDefinition, policy: PolicyReader): FsToolDefinition {
  return {
    ...tool,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const resolved = policy();
      try {
        const result = await tool.execute(toolCallId, params, signal, onUpdate, ctx);
        return applySandboxReport(result, {
          mode: resolved.mode,
          denied: false,
          enforcement: fsSandboxEnforcement(resolved),
          failure: null,
          note: null,
        });
      } catch (error) {
        if (!isSandboxDeniedError(error)) throw error;
        return applySandboxReport(
          { content: [], details: undefined, isError: true },
          sandboxDenialReport({
            mode: resolved.mode,
            enforcement: fsSandboxEnforcement(resolved),
            detail: `Path: ${error.path}`,
          }),
        );
      }
    },
  };
}

export function createPiWorkReadTool(cwd: string, policy: PolicyReader): FsToolDefinition {
  return fenced(createReadToolDefinition(cwd, { operations: createSandboxedReadOperations() }), policy);
}

export function createPiWorkEditTool(cwd: string, policy: PolicyReader): FsToolDefinition {
  return fenced(createEditToolDefinition(cwd, { operations: createSandboxedEditOperations(policy) }), policy);
}

export function createPiWorkWriteTool(cwd: string, policy: PolicyReader): FsToolDefinition {
  return fenced(createWriteToolDefinition(cwd, { operations: createSandboxedWriteOperations(policy) }), policy);
}
