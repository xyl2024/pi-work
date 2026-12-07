import {
  renderMemoryDigest,
  renderMemoryInjectionBlock,
  type MemoryDigest,
} from "@/lib/shared/memory-note";
import { createLogger } from "./logger";
import { isMemoryEnabledForCwd } from "./memory-cwd-store";
import { listMemoryNotes, memoryNotesDir } from "./memory-notes";

const log = createLogger("memory-injection");

export interface MemorySessionInjection {
  enabled: boolean;
  block: string | null;
}

export interface MemoryPromptPreview {
  digest: MemoryDigest;
  block: string;
}

export function loadMemoryPromptPreview(cwd: string): MemoryPromptPreview | null {
  try {
    const dir = memoryNotesDir();
    const { notes } = listMemoryNotes(dir);
    const digest = renderMemoryDigest({ notes, cwd });
    return { digest, block: renderMemoryInjectionBlock(digest, dir) };
  } catch (error) {
    log.warn("memory notes unreadable; no memory block for this session", { error });
    return null;
  }
}

function loadMemoryBlock(enabled: boolean, cwd: string): string | null {
  if (!enabled) return null;
  return loadMemoryPromptPreview(cwd)?.block ?? null;
}

export function loadMemoryPromptBlock(enabled: boolean, cwd: string): string | null {
  return loadMemoryBlock(enabled, cwd);
}

export function resolveMemoryInjectionForSession(
  cwd: string,
  globalEnabled: boolean,
): MemorySessionInjection {
  let enabled: boolean;
  try {
    enabled = isMemoryEnabledForCwd(cwd, globalEnabled);
  } catch (error) {
    log.warn("memory cwd overrides unreadable; memory stays off for this session", { cwd, error });
    return { enabled: false, block: null };
  }
  return { enabled, block: loadMemoryBlock(enabled, cwd) };
}
