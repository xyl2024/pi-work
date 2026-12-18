import { existsSync } from "node:fs";
import { join } from "node:path";
import { readTextFileStrippingBom } from "./text-files";

export function loadAppendSystemPromptBase(options: { cwd: string; agentDir: string }): string[] {
  const projectPath = join(options.cwd, ".pi", "APPEND_SYSTEM.md");
  const globalPath = join(options.agentDir, "APPEND_SYSTEM.md");
  const selected = existsSync(projectPath) ? projectPath : existsSync(globalPath) ? globalPath : undefined;
  if (!selected) return [];
  const content = readTextFileStrippingBom(selected);
  return content === undefined ? [] : [content];
}
