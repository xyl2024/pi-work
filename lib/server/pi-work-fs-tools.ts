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
} from "./sandbox/fs";
import type { ResolvedSandboxPolicy } from "./sandbox/policy";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FsToolDefinition = ToolDefinition<any, any, any>;

type PolicyReader = () => ResolvedSandboxPolicy;

export function createPiWorkReadTool(cwd: string): FsToolDefinition {
  return createReadToolDefinition(cwd, { operations: createSandboxedReadOperations() });
}

export function createPiWorkEditTool(cwd: string, policy: PolicyReader): FsToolDefinition {
  return createEditToolDefinition(cwd, { operations: createSandboxedEditOperations(policy) });
}

export function createPiWorkWriteTool(cwd: string, policy: PolicyReader): FsToolDefinition {
  return createWriteToolDefinition(cwd, { operations: createSandboxedWriteOperations(policy) });
}
