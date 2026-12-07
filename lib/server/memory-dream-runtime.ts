import { dataPath } from "./data-dir";
import { createMemoryDreamManager, type MemoryDreamManager } from "./memory-dreams";
import { createMemoryDreamSessionLauncher, memoryDreamSessionDirs } from "./memory-dream-session";
import { memoryDreamStore } from "./memory-dream-store";
import { listSessionsFromIndex } from "./sessions/index-store";
import { MEMORY_DIR_NAME } from "@/lib/shared/memory-note";
import type { MemoryDreamSessionRef } from "@/lib/shared/memory-dream";

declare global {
  var __piMemoryDreamManager: MemoryDreamManager | undefined;
}

async function listMemoryDreamSessions(): Promise<MemoryDreamSessionRef[]> {
  const sessions = await listSessionsFromIndex();
  return sessions
    .filter((session) => session.source !== "dreaming" && session.source !== "subagent" && session.assistant !== true)
    .map((session) => ({
      sessionId: session.id,
      title: session.name?.trim() || session.firstMessage?.trim() || session.id,
      path: session.path,
      updatedAt: session.modified,
    }));
}

export function getMemoryDreamManager(): MemoryDreamManager {
  globalThis.__piMemoryDreamManager ??= createMemoryDreamManager({
    memoryDir: dataPath(MEMORY_DIR_NAME),
    now: () => new Date(),
    store: memoryDreamStore(),
    listSessions: listMemoryDreamSessions,
    runSession: createMemoryDreamSessionLauncher(),
    readOnlyRoots: memoryDreamSessionDirs,
  });
  return globalThis.__piMemoryDreamManager;
}

export type { MemoryDreamManager };
