import { NextResponse } from "next/server";
import { readConfig } from "@/lib/server/config";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import {
  deleteMemoryNote,
  memoryNotesArchiveDir,
  memoryNotesDir,
  readMemoryNote,
  writeMemoryNote,
} from "@/lib/server/memory-notes";
import { resolveSessionPath } from "@/lib/server/sessions";
import {
  isAllowedMemoryNoteFileName,
  memoryNoteDraftProblems,
  parseMemoryNote,
  serializeMemoryNote,
} from "@/lib/shared/memory-note";
import {
  memoryNoteDraftOf,
  memoryNoteRowFrom,
  parseMemoryNoteDraft,
  parseMemorySource,
  type MemoryNoteSourceRef,
} from "@/lib/shared/memory-view";

export const dynamic = "force-dynamic";

const log = createLogger("api/memory/note");

function memoryDisabled(): NextResponse {
  return NextResponse.json({ error: "Memory is not enabled" }, { status: 404 });
}

async function resolveSources(sources: readonly string[]): Promise<MemoryNoteSourceRef[]> {
  const refs: MemoryNoteSourceRef[] = [];
  for (const raw of sources) {
    const source = parseMemorySource(raw);
    if (source === null) continue;
    refs.push({ raw, ...source, resolvable: (await resolveSessionPath(source.sessionId)) !== null });
  }
  return refs;
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  if (readConfig().memory.enabled !== true) return memoryDisabled();
  const params = new URL(req.url).searchParams;
  const file = params.get("file");
  const archive = params.get("archive") === "1";
  if (!file) return NextResponse.json({ error: "file is required" }, { status: 400 });
  if (!isAllowedMemoryNoteFileName(file)) {
    return NextResponse.json({ error: "Invalid memory note file name" }, { status: 400 });
  }
  const record = readMemoryNote(file, archive ? memoryNotesArchiveDir() : memoryNotesDir());
  if (record === null) {
    return NextResponse.json({ error: "Memory note not found" }, { status: 404 });
  }
  const parsed = parseMemoryNote(file, record.content);
  if (parsed.note === null) {
    log.warn("memory note unreadable", { file, diagnostics: parsed.diagnostics });
    return NextResponse.json({ error: parsed.diagnostics.join("; ") }, { status: 400 });
  }
  const note = parsed.note;
  log.info("memory note read", { file, archive, durationMs: elapsedMs(startedAt) });
  return NextResponse.json({
    note: memoryNoteRowFrom(note, archive),
    draft: memoryNoteDraftOf(note),
    sources: await resolveSources(note.sources),
    mtime: record.mtime,
  });
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  if (readConfig().memory.enabled !== true) return memoryDisabled();
  const body = (await req.json().catch(() => undefined)) as { file?: unknown; draft?: unknown } | undefined;
  if (typeof body?.file !== "string") {
    return NextResponse.json({ error: "file is required" }, { status: 400 });
  }
  if (!isAllowedMemoryNoteFileName(body.file)) {
    return NextResponse.json({ error: "Invalid memory note file name" }, { status: 400 });
  }
  const draft = parseMemoryNoteDraft(body.draft);
  if (draft === null) return NextResponse.json({ error: "draft is required" }, { status: 400 });
  const problems = memoryNoteDraftProblems(draft);
  if (problems.length > 0) {
    return NextResponse.json({ error: "Invalid memory note", problems }, { status: 400 });
  }
  if (readMemoryNote(body.file) !== null) {
    return NextResponse.json({ error: "Memory note already exists" }, { status: 409 });
  }
  const written = writeMemoryNote(body.file, serializeMemoryNote(draft), { force: true });
  if (written === null) {
    return NextResponse.json({ error: "Invalid memory note file name" }, { status: 400 });
  }
  log.info("memory note created", { file: body.file, durationMs: elapsedMs(startedAt) });
  return NextResponse.json({ created: true, mtime: written.mtime });
}

export async function PUT(req: Request) {
  const startedAt = Date.now();
  if (readConfig().memory.enabled !== true) return memoryDisabled();
  const body = (await req.json().catch(() => undefined)) as
    | { file?: unknown; draft?: unknown; mtime?: unknown; force?: unknown }
    | undefined;
  if (typeof body?.file !== "string") {
    return NextResponse.json({ error: "file is required" }, { status: 400 });
  }
  if (!isAllowedMemoryNoteFileName(body.file)) {
    return NextResponse.json({ error: "Invalid memory note file name" }, { status: 400 });
  }
  const draft = parseMemoryNoteDraft(body.draft);
  if (draft === null) return NextResponse.json({ error: "draft is required" }, { status: 400 });
  const problems = memoryNoteDraftProblems(draft);
  if (problems.length > 0) {
    return NextResponse.json({ error: "Invalid memory note", problems }, { status: 400 });
  }
  if (readMemoryNote(body.file) === null) {
    return NextResponse.json({ error: "Memory note not found" }, { status: 404 });
  }
  const result = writeMemoryNote(body.file, serializeMemoryNote(draft), {
    openedMtime: typeof body.mtime === "string" ? body.mtime : undefined,
    force: body.force === true,
  });
  if (result === null) {
    return NextResponse.json({ error: "Invalid memory note file name" }, { status: 400 });
  }
  if (result.status === "conflict") {
    log.info("memory note write conflicted", { file: body.file, durationMs: elapsedMs(startedAt) });
    return NextResponse.json(
      { error: "Memory note changed on disk", content: result.content, mtime: result.mtime },
      { status: 409 },
    );
  }
  log.info("memory note written", { file: body.file, durationMs: elapsedMs(startedAt) });
  return NextResponse.json({ mtime: result.mtime });
}

export async function DELETE(req: Request) {
  const startedAt = Date.now();
  if (readConfig().memory.enabled !== true) return memoryDisabled();
  const file = new URL(req.url).searchParams.get("file");
  if (!file) return NextResponse.json({ error: "file is required" }, { status: 400 });
  if (!isAllowedMemoryNoteFileName(file)) {
    return NextResponse.json({ error: "Invalid memory note file name" }, { status: 400 });
  }
  if (!deleteMemoryNote(file)) {
    return NextResponse.json({ error: "Memory note not found" }, { status: 404 });
  }
  log.info("memory note deleted", { file, durationMs: elapsedMs(startedAt) });
  return NextResponse.json({ deleted: true });
}
