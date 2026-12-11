import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import {
  isAllowedMemoryNoteFileName,
  MEMORY_ARCHIVE_DIR_NAME,
  MEMORY_DIR_NAME,
  MEMORY_NOTES_DIR_NAME,
  parseMemoryNote,
  type MemoryNote,
} from "@/lib/shared/memory-note";
import { dataPath } from "./data-dir";
import { createLogger } from "./logger";
import { writeFileAtomic } from "./atomic-write";

const log = createLogger("memory/notes");

export function memoryNotesDir(): string {
  return dataPath(MEMORY_DIR_NAME, MEMORY_NOTES_DIR_NAME);
}

export function memoryNotesArchiveDir(): string {
  return join(memoryNotesDir(), MEMORY_ARCHIVE_DIR_NAME);
}

function statMtime(filePath: string): string {
  return statSync(filePath).mtime.toISOString();
}

function noteFilePath(dir: string, file: string): string | null {
  if (!isAllowedMemoryNoteFileName(file)) return null;
  return join(dir, file);
}

function markdownFileNames(dir: string): string[] {
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((name) => isAllowedMemoryNoteFileName(name))
      .sort((left, right) => left.localeCompare(right));
  } catch (error) {
    log.warn("memory notes directory unreadable; treating it as empty", { dir, error });
    return [];
  }
}

export interface MemoryNoteListing {
  notes: MemoryNote[];
  diagnostics: string[];
}

export function listMemoryNotes(dir: string = memoryNotesDir()): MemoryNoteListing {
  const notes: MemoryNote[] = [];
  const diagnostics: string[] = [];
  for (const file of markdownFileNames(dir)) {
    let raw: string;
    try {
      raw = readFileSync(join(dir, file), "utf8");
    } catch (error) {
      log.warn("memory note unreadable; skipping it", { file, error });
      continue;
    }
    const parsed = parseMemoryNote(file, raw);
    diagnostics.push(...parsed.diagnostics);
    if (parsed.note === null) {
      log.warn("memory note skipped", { file, diagnostics: parsed.diagnostics });
      continue;
    }
    notes.push(parsed.note);
  }
  return { notes, diagnostics };
}

export function readMemoryNote(
  file: string,
  dir: string = memoryNotesDir(),
): { content: string; mtime: string } | null {
  const filePath = noteFilePath(dir, file);
  if (filePath === null) return null;
  try {
    return { content: readFileSync(filePath, "utf8"), mtime: statMtime(filePath) };
  } catch {
    return null;
  }
}

export type MemoryNoteWriteResult =
  { status: "written"; mtime: string } | { status: "conflict"; content: string; mtime: string } | null;

export function writeMemoryNote(
  file: string,
  content: string,
  options: { openedMtime?: string; force?: boolean } = {},
  dir: string = memoryNotesDir(),
): MemoryNoteWriteResult {
  const filePath = noteFilePath(dir, file);
  if (filePath === null) return null;
  if (options.openedMtime !== undefined && options.force !== true) {
    const mtime = statMtime(filePath);
    if (mtime !== options.openedMtime) {
      return { status: "conflict", content: readFileSync(filePath, "utf8"), mtime };
    }
  }
  writeFileAtomic(filePath, content);
  return { status: "written", mtime: statMtime(filePath) };
}

export function deleteMemoryNote(file: string, dir: string = memoryNotesDir()): boolean {
  const filePath = noteFilePath(dir, file);
  if (filePath === null) return false;
  try {
    unlinkSync(filePath);
    return true;
  } catch {
    return false;
  }
}
