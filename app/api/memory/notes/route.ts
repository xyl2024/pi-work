import { NextResponse } from "next/server";
import { readConfig } from "@/lib/server/config";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { loadMemoryPromptPreview } from "@/lib/server/memory-injection";
import { listMemoryNotes, memoryNotesArchiveDir } from "@/lib/server/memory-notes";
import { memoryNoteRowFrom } from "@/lib/shared/memory-view";

export const dynamic = "force-dynamic";

const log = createLogger("api/memory/notes");

export async function GET(req: Request) {
  const startedAt = Date.now();
  if (readConfig().memory.enabled !== true) {
    log.info("memory notes list rejected", { status: 404, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: "Memory is not enabled" }, { status: 404 });
  }
  const cwd = new URL(req.url).searchParams.get("cwd") ?? "";
  try {
    const active = listMemoryNotes();
    const archived = listMemoryNotes(memoryNotesArchiveDir());
    const preview = loadMemoryPromptPreview(cwd);
    const digest = preview?.digest ?? { text: "", lines: [], omitted: 0 };
    log.info("memory notes listed", {
      cwd,
      count: active.notes.length,
      archived: archived.notes.length,
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json({
      notes: active.notes.map((note) => memoryNoteRowFrom(note, false)),
      archived: archived.notes.map((note) => memoryNoteRowFrom(note, true)),
      digest: { lines: digest.lines, omitted: digest.omitted },
      diagnostics: [...active.diagnostics, ...archived.diagnostics],
    });
  } catch (error) {
    log.error("memory notes list failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
