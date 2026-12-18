import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

function readPromptFile(filePath: string): string | undefined {
  if (!existsSync(filePath)) return undefined;
  try {
    const content = readFileSync(filePath, "utf-8");
    return content.startsWith("\uFEFF") ? content.slice(1) : content;
  } catch {
    return undefined;
  }
}

export function loadAppendSystemPromptBase(options: { cwd: string; agentDir: string }): string[] {
  const projectPath = join(options.cwd, ".pi", "APPEND_SYSTEM.md");
  const globalPath = join(options.agentDir, "APPEND_SYSTEM.md");
  const selected = existsSync(projectPath) ? projectPath : existsSync(globalPath) ? globalPath : undefined;
  if (!selected) return [];
  const content = readPromptFile(selected);
  return content === undefined ? [] : [content];
}
