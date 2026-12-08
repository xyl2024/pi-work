import { join } from "node:path";
import { MEMORY_DREAMS_DIR_NAME } from "@/lib/shared/memory-dream";
import { MEMORY_ARCHIVE_DIR_NAME, MEMORY_NOTES_DIR_NAME } from "@/lib/shared/memory-note";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";

export interface MemoryDreamSandboxRoots {
  memoryDir: string;
  lockPath: string;
  sessionDirs: readonly string[];
}

export function writeMemoryDreamSandboxPolicy(roots: MemoryDreamSandboxRoots): SandboxPolicy {
  const notesDir = join(roots.memoryDir, MEMORY_NOTES_DIR_NAME);
  return {
    mode: "workspace-write",
    approval: "never",
    roots: {
      writable: [notesDir, join(notesDir, MEMORY_ARCHIVE_DIR_NAME), join(roots.memoryDir, MEMORY_DREAMS_DIR_NAME)],
      readOnly: [roots.lockPath, ...roots.sessionDirs],
    },
  };
}
