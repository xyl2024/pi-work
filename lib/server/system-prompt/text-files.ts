import { existsSync, readFileSync } from "node:fs";

export function stripBom(content: string): string {
  return content.startsWith("\uFEFF") ? content.slice(1) : content;
}

export function readTextFileStrippingBom(filePath: string): string | undefined {
  if (!existsSync(filePath)) return undefined;
  try {
    return stripBom(readFileSync(filePath, "utf-8"));
  } catch {
    return undefined;
  }
}
