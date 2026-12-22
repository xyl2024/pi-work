import {
  createEditToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FsToolDefinition = ToolDefinition<any, any, any>;

export function createPiWorkReadTool(cwd: string): FsToolDefinition {
  return createReadToolDefinition(cwd);
}

export function createPiWorkEditTool(cwd: string): FsToolDefinition {
  return createEditToolDefinition(cwd);
}

export function createPiWorkWriteTool(cwd: string): FsToolDefinition {
  return createWriteToolDefinition(cwd);
}
