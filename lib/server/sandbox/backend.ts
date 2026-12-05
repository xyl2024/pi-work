import { accessSync, constants as fsConstants } from "node:fs";
import { delimiter, join } from "node:path";
import type { ResolvedSandboxPolicy } from "./policy";
import type { ConfineResult, SandboxBackendResolution, SandboxBackends, ShellArgv } from "./contracts";
import { bwrapBackend } from "./bwrap";
import { seatbeltBackend } from "./seatbelt";

export type {
  ConfineResult,
  ConfinedArgv,
  SandboxBackend,
  SandboxBackendResolution,
  SandboxBackends,
  SandboxEnforcement,
  ShellArgv,
} from "./contracts";

export function findOnPath(name: string): string | null {
  const path = process.env.PATH ?? "";
  for (const dir of path.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    try {
      accessSync(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
}

export interface SandboxBackendsOptions {
  platform?: NodeJS.Platform;
  findExecutable?: (name: string) => string | null;
}

function probe(platform: NodeJS.Platform, findExecutable: (name: string) => string | null): SandboxBackendResolution {
  if (platform === "linux") {
    const bwrap = findExecutable("bwrap");
    if (bwrap) return { kind: "backend", backend: bwrapBackend(bwrap) };
    return { kind: "none", reason: "bubblewrap (bwrap) was not found on PATH" };
  }
  if (platform === "darwin") {
    const seatbelt = findExecutable("sandbox-exec");
    if (seatbelt) return { kind: "backend", backend: seatbeltBackend(seatbelt) };
    return { kind: "none", reason: "sandbox-exec was not found on PATH" };
  }
  return { kind: "none", reason: `no sandbox backend for ${platform}` };
}

export function createSandboxBackends(options: SandboxBackendsOptions = {}): SandboxBackends {
  const platform = options.platform ?? process.platform;
  const findExecutable = options.findExecutable ?? findOnPath;
  let resolved: Promise<SandboxBackendResolution> | null = null;
  return {
    resolve() {
      resolved ??= Promise.resolve(probe(platform, findExecutable));
      return resolved;
    },
  };
}

let sharedBackends: SandboxBackends | null = null;

export function getSandboxBackends(): SandboxBackends {
  sharedBackends ??= createSandboxBackends();
  return sharedBackends;
}

export async function confineCommand(
  argv: ShellArgv,
  policy: ResolvedSandboxPolicy,
  backends: SandboxBackends,
): Promise<ConfineResult> {
  if (policy.writableRoots.kind === "anywhere") {
    return { kind: "confined", argv: { ...argv, enforcement: "none" }, backend: null };
  }
  const resolved = await backends.resolve();
  if (resolved.kind === "none") return { kind: "no-backend", reason: resolved.reason };
  const backend = resolved.backend;
  try {
    return { kind: "confined", argv: await backend.confine(argv, policy), backend: backend.name };
  } catch (error) {
    return {
      kind: "backend-failed",
      backend: backend.name,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}
