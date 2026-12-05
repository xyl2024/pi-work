import { constants, createReadStream as fsCreateReadStream, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  detectSupportedImageMimeTypeFromFile,
  type EditOperations,
  type ReadOperations,
  type WriteOperations,
} from "@earendil-works/pi-coding-agent";
import { sandboxDenialText } from "../../shared/sandbox-denial";
import type { SandboxMode } from "../../shared/sandbox-policy";
import type { SandboxEnforcement } from "./contracts";
import type { ResolvedSandboxPolicy } from "./policy";

export const FS_SANDBOX_DENIED = "FS_SANDBOX_DENIED";

const MAX_SYMLINK_HOPS = 32;

export class SandboxDeniedError extends Error {
  readonly code: typeof FS_SANDBOX_DENIED = FS_SANDBOX_DENIED;

  constructor(
    readonly mode: SandboxMode,
    readonly path: string,
  ) {
    super(`${sandboxDenialText(mode)} Path: ${path}`);
    this.name = "SandboxDeniedError";
  }
}

export function isSandboxDeniedError(error: unknown): error is SandboxDeniedError {
  if (error instanceof SandboxDeniedError) return true;
  return (error as { code?: unknown } | null)?.code === FS_SANDBOX_DENIED;
}

function entryOrNull(path: string): ReturnType<typeof lstatSync> | null {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

function realpathOrNull(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

function linkOrNull(path: string): string | null {
  try {
    return readlinkSync(path);
  } catch {
    return null;
  }
}

export function canonicalTargetPath(target: string): string {
  const absolute = resolve(target);
  const unborn: string[] = [];
  let current = absolute;
  for (let hops = 0; hops < MAX_SYMLINK_HOPS; hops += 1) {
    const entry = entryOrNull(current);
    if (!entry) {
      const link = linkOrNull(current);
      if (link) {
        current = resolve(dirname(current), link);
        continue;
      }
      const parent = dirname(current);
      if (parent === current) return absolute;
      unborn.unshift(basename(current));
      current = parent;
      continue;
    }
    if (entry.isSymbolicLink()) {
      const link = linkOrNull(current);
      if (!link) return absolute;
      current = resolve(dirname(current), link);
      continue;
    }
    return join(realpathOrNull(current) ?? current, ...unborn);
  }
  return absolute;
}

function within(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

export function fsSandboxEnforcement(policy: ResolvedSandboxPolicy): SandboxEnforcement {
  return policy.writableRoots.kind === "anywhere" ? "none" : "full";
}

export function assertWritable(resolved: ResolvedSandboxPolicy, target: string): void {
  const roots = resolved.writableRoots;
  if (roots.kind === "anywhere") return;
  if (roots.kind === "within") {
    const canonical = canonicalTargetPath(target);
    if (roots.roots.some((root) => within(root, canonical))) return;
  }
  throw new SandboxDeniedError(resolved.mode, target);
}

type PolicyReader = () => ResolvedSandboxPolicy;

async function* streamFile(path: string, options: { signal?: AbortSignal }): AsyncIterable<Uint8Array> {
  yield* fsCreateReadStream(path, { signal: options.signal });
}

export function createSandboxedReadOperations(): ReadOperations {
  return {
    readFile: (path) => readFile(path),
    access: (path) => access(path, constants.R_OK),
    detectImageMimeType: (path) => detectSupportedImageMimeTypeFromFile(path),
    createReadStream: (path, options) => streamFile(path, options),
  };
}

export function createSandboxedWriteOperations(policy: PolicyReader): WriteOperations {
  return {
    mkdir: async (dir) => {
      assertWritable(policy(), dir);
      await mkdir(dir, { recursive: true });
    },
    writeFile: async (path, content) => {
      assertWritable(policy(), path);
      await writeFile(path, content, "utf-8");
    },
  };
}

export function createSandboxedEditOperations(policy: PolicyReader): EditOperations {
  return {
    readFile: (path) => readFile(path),
    access: (path) => access(path, constants.R_OK | constants.W_OK),
    writeFile: async (path, content) => {
      assertWritable(policy(), path);
      await writeFile(path, content, "utf-8");
    },
  };
}
