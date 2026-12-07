import { constants, createReadStream as fsCreateReadStream, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  detectSupportedImageMimeTypeFromFile,
  type EditOperations,
  type ReadOperations,
  type WriteOperations,
} from "@earendil-works/pi-coding-agent";
import { sandboxDenialText } from "../../shared/sandbox-denial";
import type { SandboxMode } from "../../shared/sandbox-policy";
import type { SandboxEnforcement } from "./contracts";
import { writableRootsAllow, isWithinPath, type ResolvedSandboxPolicy } from "./policy";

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

export class UnresolvablePathError extends Error {
  constructor(readonly path: string) {
    super(`The fence could not resolve ${path}`);
    this.name = "UnresolvablePathError";
  }
}

function isMissingPath(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

function entryOrNull(path: string): ReturnType<typeof lstatSync> | null {
  try {
    return lstatSync(path);
  } catch (error) {
    if (isMissingPath(error)) return null;
    throw new UnresolvablePathError(path);
  }
}

function realpathOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    throw new UnresolvablePathError(path);
  }
}

function linkOrNull(path: string): string | null {
  try {
    return readlinkSync(path);
  } catch (error) {
    if (isMissingPath(error)) return null;
    throw new UnresolvablePathError(path);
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
      if (!link) throw new UnresolvablePathError(current);
      current = resolve(dirname(current), link);
      continue;
    }
    return join(realpathOf(current), ...unborn);
  }
  throw new UnresolvablePathError(absolute);
}

export function fsSandboxEnforcement(policy: ResolvedSandboxPolicy): SandboxEnforcement {
  return policy.writableRoots.kind === "anywhere" ? "none" : "full";
}

export function assertWritable(resolved: ResolvedSandboxPolicy, target: string): void {
  const roots = resolved.writableRoots;
  if (roots.kind === "anywhere") return;
  let canonical: string;
  try {
    canonical = canonicalTargetPath(target);
  } catch {
    throw new SandboxDeniedError(resolved.mode, target);
  }
  if (resolved.readOnlyRoots.some((root) => isWithinPath(root, canonical))) {
    throw new SandboxDeniedError(resolved.mode, target);
  }
  if (writableRootsAllow(roots, canonical)) return;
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
