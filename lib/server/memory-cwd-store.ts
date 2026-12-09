import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { writeFileAtomic } from "./atomic-write";
import { dataPath } from "./data-dir";

const FILE_NAME = "memory-cwd.json";

export type MemoryCwdOverrides = Record<string, true>;

function overridesPath(): string {
  return dataPath(FILE_NAME);
}

export function readMemoryCwdOverrides(): MemoryCwdOverrides {
  const path = overridesPath();
  if (!existsSync(path)) return {};
  const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${FILE_NAME} must contain a cwd-keyed object`);
  }
  const overrides: MemoryCwdOverrides = {};
  for (const [cwd, value] of Object.entries(parsed)) {
    if (value === true) overrides[cwd] = true;
  }
  return overrides;
}

export function isMemoryEnabledForCwd(cwd: string, globalEnabled: boolean): boolean {
  if (!globalEnabled) return false;
  return readMemoryCwdOverrides()[cwd] === true;
}

export function writeMemoryCwdEnabled(cwd: string, enabled: boolean): MemoryCwdOverrides {
  const overrides = readMemoryCwdOverrides();
  if (enabled) {
    overrides[cwd] = true;
  } else {
    delete overrides[cwd];
  }
  const path = overridesPath();
  if (Object.keys(overrides).length === 0) {
    try {
      unlinkSync(path);
    } catch {
    }
    return overrides;
  }
  writeFileAtomic(path, JSON.stringify(overrides, null, 2) + "\n");
  return overrides;
}
