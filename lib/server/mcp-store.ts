import { existsSync, readFileSync } from "node:fs";
import { writeFileAtomic } from "./atomic-write";
import { dataPath } from "./data-dir";
import type { McpServerConfig, McpServersFile } from "@/lib/shared/mcp";

const FILE_NAME = "mcp.json";

function filePath(): string {
  return dataPath(FILE_NAME);
}

export function readMcpServers(): McpServerConfig[] {
  const path = filePath();
  if (!existsSync(path)) return [];
  const parsed = JSON.parse(readFileSync(path, "utf8")) as McpServersFile;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.servers)) {
    throw new Error(`${FILE_NAME} must contain a servers array`);
  }
  return parsed.servers;
}

export function writeMcpServers(servers: McpServerConfig[]): void {
  writeFileAtomic(filePath(), JSON.stringify({ servers }, null, 2) + "\n");
}
