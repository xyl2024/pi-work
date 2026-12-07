import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { ApprovalPolicy, SandboxMode, SandboxPolicy } from "../../shared/sandbox-policy";

export type WritableRoots =
  | { kind: "none" }
  | { kind: "within"; roots: readonly string[] }
  | { kind: "anywhere" };

export interface ResolvedSandboxPolicy {
  mode: SandboxMode;
  approval: ApprovalPolicy;
  writableRoots: WritableRoots;
  readOnlyRoots: readonly string[];
}

export function isWithinPath(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

export function writableRootsAllow(roots: WritableRoots, canonicalTarget: string): boolean {
  if (roots.kind === "anywhere") return true;
  if (roots.kind !== "within") return false;
  return roots.roots.some((root) => isWithinPath(root, canonicalTarget));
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
  const readOnlyRoots = uniquePaths(policy.roots?.readOnly ?? []);
  const base = { mode: policy.mode, approval: policy.approval, readOnlyRoots };
  if (policy.mode === "read-only") return { ...base, writableRoots: { kind: "none" } };
  if (policy.mode === "full-access") return { ...base, writableRoots: { kind: "anywhere" } };
  const custom = policy.roots?.writable ?? [];
  const roots = custom.length > 0 ? uniquePaths(custom) : uniquePaths([cwd, tmpdir()]);
  return { ...base, writableRoots: { kind: "within", roots } };
}
