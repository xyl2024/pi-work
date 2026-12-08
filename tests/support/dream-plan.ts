import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseMemoryDreamPlan } from "@/lib/shared/memory-dream";
import { MEMORY_ARCHIVE_DIR_NAME, MEMORY_NOTES_DIR_NAME, serializeMemoryNote } from "@/lib/shared/memory-note";

export interface PerformedDreamPlan {
  written: string[];
  held: string[];
}

export function performMemoryDreamPlan(input: {
  memoryDir: string;
  runId: string;
  plan: unknown;
  hold?: readonly string[];
}): PerformedDreamPlan {
  const parsed = parseMemoryDreamPlan(input.plan);
  if (parsed.plan === null) return { written: [], held: [] };
  const notesDir = join(input.memoryDir, MEMORY_NOTES_DIR_NAME);
  const archiveDir = join(notesDir, MEMORY_ARCHIVE_DIR_NAME);
  const hold = new Set(input.hold ?? []);
  const written: string[] = [];
  const held: string[] = [];

  for (const change of parsed.plan.changes) {
    if (hold.has(change.file)) {
      held.push(change.file);
      continue;
    }
    if (change.action === "archive") {
      mkdirSync(archiveDir, { recursive: true });
      const target = change.file;
      try {
        renameSync(join(notesDir, change.file), join(archiveDir, target));
      } catch {
        const suffix = input.runId.slice(0, 8);
        const renamed = change.file.endsWith(".md")
          ? `${change.file.slice(0, -3)}-${suffix}.md`
          : `${change.file}-${suffix}`;
        renameSync(join(notesDir, change.file), join(archiveDir, renamed));
      }
      written.push(change.file);
      continue;
    }
    if (change.note === null) continue;
    writeFileSync(join(notesDir, change.file), serializeMemoryNote(change.note), "utf8");
    written.push(change.file);
  }

  return { written, held };
}
