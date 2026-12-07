import { existsSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import {
  MEMORY_ARCHIVE_SUFFIX,
  MEMORY_DIR_NAME,
  MEMORY_NOTES_DIR_NAME,
  planMemoryNotesMigration,
  type MemoryNotesMigrationPlan,
} from "@/lib/shared/memory-note";
import { createLogger } from "./logger";
import { dataPath } from "./data-dir";
import { writeFileAtomic } from "./atomic-write";

const log = createLogger("memory/migration");

const LEGACY_INDEX_FILE = "INDEX.md";
const LEGACY_DETAIL_FILES = [LEGACY_INDEX_FILE, "MEMORY.md", "USER.md"] as const;

function readOptional(filePath: string): string | null {
  if (!existsSync(filePath)) return null;
  try {
    return readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

function removeArchivedLegacyFiles(dir: string, plan: MemoryNotesMigrationPlan): void {
  for (const archive of plan.archives) {
    if (archive.to !== `${archive.from}${MEMORY_ARCHIVE_SUFFIX}`) continue;
    renameSync(join(dir, archive.from), join(dir, archive.to));
  }
}

export function runMemoryMigration(memoryDir: string = dataPath(MEMORY_DIR_NAME)): void {
  try {
    const notesDir = join(memoryDir, MEMORY_NOTES_DIR_NAME);
    const indexRaw = readOptional(join(memoryDir, LEGACY_INDEX_FILE));
    const memoryRaw = readOptional(join(memoryDir, "MEMORY.md"));
    const userRaw = readOptional(join(memoryDir, "USER.md"));
    if (indexRaw === null && memoryRaw === null && userRaw === null) return;

    const detailFiles: Record<string, string> = {};
    for (const name of readdirSync(memoryDir)) {
      if ((LEGACY_DETAIL_FILES as readonly string[]).includes(name)) continue;
      if (!name.endsWith(".md")) continue;
      const raw = readOptional(join(memoryDir, name));
      if (raw !== null) detailFiles[name] = raw;
    }

    const existingNotes = existsSync(notesDir) ? readdirSync(notesDir).filter((name) => name.endsWith(".md")) : [];
    const plan = planMemoryNotesMigration({ indexRaw, memoryRaw, userRaw, detailFiles, existingNotes });
    if (plan === null) return;

    for (const write of plan.writes) {
      const target = join(notesDir, write.file);
      if (existsSync(target) && readFileSync(target, "utf8").trim().length > 0) continue;
      writeFileAtomic(target, write.content);
    }
    removeArchivedLegacyFiles(memoryDir, plan);
  } catch (error) {
    log.warn("memory migration failed, continuing:", { error });
  }
}
