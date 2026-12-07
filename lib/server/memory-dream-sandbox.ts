import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";

export interface MemoryDreamSandboxRoots {
  workDir: string;
  notesDir: string;
  sessionDirs: readonly string[];
}

export function writeMemoryDreamSandboxPolicy(roots: MemoryDreamSandboxRoots): SandboxPolicy {
  return {
    mode: "workspace-write",
    approval: "never",
    roots: {
      writable: [roots.workDir],
      readOnly: [roots.notesDir, ...roots.sessionDirs],
    },
  };
}
