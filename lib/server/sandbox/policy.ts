import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import type { ApprovalPolicy, SandboxMode, SandboxPolicy } from "../../shared/sandbox-policy";

export type WritableRoots =
  | { kind: "none" }
  | { kind: "within"; roots: readonly string[] }
  | { kind: "anywhere" };

export interface ResolvedSandboxPolicy {
  mode: SandboxMode;
  approval: ApprovalPolicy;
  writableRoots: WritableRoots;
}

export function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function uniquePaths(paths: readonly (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const path of paths) {
    if (!path) continue;
    const canonical = canonicalPath(path);
    if (!out.includes(canonical)) out.push(canonical);
  }
  return out;
}

export function resolveSandboxPolicy(
  policy: SandboxPolicy,
  cwd: string | null | undefined,
): ResolvedSandboxPolicy {
  const base = { mode: policy.mode, approval: policy.approval };
  if (policy.mode === "read-only") return { ...base, writableRoots: { kind: "none" } };
  if (policy.mode === "full-access") return { ...base, writableRoots: { kind: "anywhere" } };
  return {
    ...base,
    writableRoots: { kind: "within", roots: uniquePaths([cwd, tmpdir()]) },
  };
}
