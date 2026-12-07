import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

const SCANNED_ROOTS = ["lib", "app", "components"];
const SCANNED_EXTENSIONS = new Set([".ts", ".tsx"]);
const RETIRED_ROUTES = ["app/api/memory/file", "app/api/memory/files"];
const RETIRED_IDENTIFIERS = [
  "MEMORY_INDEX_FILE",
  "parseMemoryIndexDescriptions",
  "removeMemoryIndexEntry",
  "orderMemoryFileNames",
  "memoryCategoryFileName",
  "isAllowedMemoryFileName",
  "filterMemoryFiles",
  "MemoryFileEntry",
  "MEMORY_ENTRY_SEPARATOR",
  "listMemoryFiles",
  "lib/shared/memory-main-view",
  "lib/server/memory-files",
];

function sourceFiles(dir: string): string[] {
  const absolute = path.join(repoRoot, dir);
  if (!existsSync(absolute) || !statSync(absolute).isDirectory()) return [];
  return readdirSync(absolute).flatMap((name) => {
    const relative = `${dir}/${name}`;
    const full = path.join(repoRoot, relative);
    if (statSync(full).isDirectory()) return sourceFiles(relative);
    return SCANNED_EXTENSIONS.has(path.extname(name)) ? [relative] : [];
  });
}

describe("the memory index pipeline is retired", () => {
  it("has no index route left", () => {
    for (const route of RETIRED_ROUTES) {
      expect(existsSync(path.join(repoRoot, route)), route).toBe(false);
    }
  });

  it("mentions no index symbol anywhere in lib, app or components", () => {
    const hits: string[] = [];
    for (const file of SCANNED_ROOTS.flatMap(sourceFiles)) {
      const source = readFileSync(path.join(repoRoot, file), "utf8");
      for (const identifier of RETIRED_IDENTIFIERS) {
        if (source.includes(identifier)) hits.push(`${file}: ${identifier}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
