import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { statSync } from "node:fs";
import { utimes } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GET as listNotes } from "@/app/api/memory/notes/route";
import {
  DELETE as deleteNote,
  GET as readNote,
  POST as createNote,
  PUT as writeNote,
} from "@/app/api/memory/note/route";
import { readConfig, writeConfig } from "@/lib/server/config";
import { loadMemoryPromptBlock } from "@/lib/server/memory-injection";
import { serializeMemoryNote, type MemoryNoteDraft } from "@/lib/shared/memory-note";
import { createSandbox, resetPiWorkRuntimeState, type Sandbox } from "./sandbox";

const CWD = "/home/xyl/pi-work";
const SESSION = "01a24ab9-0000-7000-8000-000000000000";

function setMemoryEnabled(enabled: boolean): void {
  writeConfig({ ...readConfig(), memory: { ...readConfig().memory, enabled } });
}

function notesDir(sandbox: Sandbox): string {
  return join(sandbox.dataDir, "memory", "notes");
}

function seedNote(
  sandbox: Sandbox,
  file: string,
  overrides: Partial<MemoryNoteDraft> = {},
  archive = false,
): void {
  const dir = archive ? join(notesDir(sandbox), "_archive") : notesDir(sandbox);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, file),
    serializeMemoryNote({
      title: "内存是唯一瓶颈",
      summary: "8G 内存，重活先看内存再动手",
      scope: "machine",
      state: "verified",
      checked: "2026-12-06",
      sources: [`${SESSION}:7fbad798`],
      pinned: false,
      body: "本机只有 8G 内存。",
      ...overrides,
    }),
    "utf8",
  );
}

async function json(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

function listRequest(cwd = CWD): Request {
  return new Request(`http://localhost/api/memory/notes?cwd=${encodeURIComponent(cwd)}`);
}

function readRequest(file: string, archive = false): Request {
  return new Request(
    `http://localhost/api/memory/note?file=${encodeURIComponent(file)}${archive ? "&archive=1" : ""}`,
  );
}

function writeRequest(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/memory/note", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function createRequest(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/memory/note", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const DRAFT: MemoryNoteDraft = {
  title: "内存是唯一瓶颈",
  summary: "8G 内存，重活先看内存再动手",
  scope: "machine",
  state: "verified",
  checked: "2026-12-06",
  sources: [`${SESSION}:7fbad798`],
  pinned: false,
  body: "本机只有 8G 内存。",
};

describe("memory notes api", () => {
  it("rejects every call while memory is disabled", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    seedNote(sandbox, "memory-budget.md");
    setMemoryEnabled(false);

    expect((await listNotes(listRequest())).status).toBe(404);
    expect((await readNote(readRequest("memory-budget.md"))).status).toBe(404);
    expect((await writeNote(writeRequest({ file: "memory-budget.md", draft: DRAFT }))).status).toBe(404);
    expect((await createNote(createRequest({ file: "new.md", draft: DRAFT }))).status).toBe(404);
    expect(
      (await deleteNote(
        new Request("http://localhost/api/memory/note?file=memory-budget.md", { method: "DELETE" }),
      )).status,
    ).toBe(404);
    resetPiWorkRuntimeState();
  });

  it("lists active and archived notes with the digest the next session would read", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    setMemoryEnabled(true);
    seedNote(sandbox, "memory-budget.md");
    seedNote(sandbox, "other-project.md", { title: "别的项目", summary: "与本项目无关", scope: "cwd:/home/xyl/other" });
    seedNote(sandbox, "old.md", { title: "旧结论", state: "refuted" }, true);

    const response = await listNotes(listRequest());
    expect(response.status).toBe(200);
    const body = (await json(response)) as {
      notes: { file: string; title: string; archived: boolean }[];
      archived: { file: string }[];
      digest: { lines: string[]; omitted: number };
    };

    expect(body.notes.map((note) => note.file)).toEqual(["memory-budget.md", "other-project.md"]);
    expect(body.archived.map((note) => note.file)).toEqual(["old.md"]);
    expect(body.digest.lines).toEqual([
      "- 内存是唯一瓶颈 — 8G 内存，重活先看内存再动手 (machine, 2026-12-06)",
    ]);
    expect(body.digest.omitted).toBe(0);
    expect(loadMemoryPromptBlock(true, CWD)).toContain(body.digest.lines[0]);
    resetPiWorkRuntimeState();
  });

  it("reads a note back as an editable draft with its sources", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    setMemoryEnabled(true);
    seedNote(sandbox, "memory-budget.md");

    const response = await readNote(readRequest("memory-budget.md"));
    expect(response.status).toBe(200);
    const body = (await json(response)) as {
      draft: MemoryNoteDraft;
      note: { file: string; archived: boolean };
      sources: { sessionId: string; entryId: string; resolvable: boolean }[];
      mtime: string;
    };

    expect(body.draft).toEqual(DRAFT);
    expect(body.note).toMatchObject({ file: "memory-budget.md", archived: false });
    expect(body.sources).toEqual([
      { raw: `${SESSION}:7fbad798`, sessionId: SESSION, entryId: "7fbad798", resolvable: false },
    ]);
    expect(body.mtime).toBe(statSync(join(notesDir(sandbox), "memory-budget.md")).mtime.toISOString());
    resetPiWorkRuntimeState();
  });

  it("reads an archived note through the same route and finds nothing outside both directories", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    setMemoryEnabled(true);
    seedNote(sandbox, "old.md", { title: "旧结论", state: "refuted" }, true);

    const archived = await readNote(readRequest("old.md", true));
    expect(archived.status).toBe(200);
    expect(((await json(archived)) as { note: { archived: boolean } }).note.archived).toBe(true);

    expect((await readNote(readRequest("old.md"))).status).toBe(404);
    expect((await readNote(readRequest("../config.yaml"))).status).toBe(400);
    resetPiWorkRuntimeState();
  });

  it("writes the edited draft back as frontmatter plus body", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    setMemoryEnabled(true);
    seedNote(sandbox, "memory-budget.md");
    const opened = (await json(await readNote(readRequest("memory-budget.md")))) as { mtime: string };

    const response = await writeNote(
      writeRequest({
        file: "memory-budget.md",
        draft: { ...DRAFT, summary: "内存只有 8G", pinned: true },
        mtime: opened.mtime,
      }),
    );
    expect(response.status).toBe(200);

    const stored = readFileSync(join(notesDir(sandbox), "memory-budget.md"), "utf8");
    expect(stored).toContain("summary: 内存只有 8G");
    expect(stored).toContain("pinned: true");
    resetPiWorkRuntimeState();
  });

  it("reports the disk version when the note changed after it was opened", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    setMemoryEnabled(true);
    seedNote(sandbox, "memory-budget.md");
    const opened = (await json(await readNote(readRequest("memory-budget.md")))) as { mtime: string };
    seedNote(sandbox, "memory-budget.md", { summary: "agent 改过的摘要" });
    const path = join(notesDir(sandbox), "memory-budget.md");
    const later = new Date(statSync(path).mtimeMs + 5000);
    await utimes(path, later, later);

    const response = await writeNote(
      writeRequest({ file: "memory-budget.md", draft: DRAFT, mtime: opened.mtime }),
    );
    expect(response.status).toBe(409);
    const body = (await json(response)) as { content?: string; mtime?: string };
    expect(body.content).toContain("agent 改过的摘要");
    expect(body.mtime).not.toBe(opened.mtime);

    const forced = await writeNote(
      writeRequest({ file: "memory-budget.md", draft: DRAFT, mtime: opened.mtime, force: true }),
    );
    expect(forced.status).toBe(200);
    resetPiWorkRuntimeState();
  });

  it("rejects a draft without a title or with an unknown scope", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    setMemoryEnabled(true);
    seedNote(sandbox, "memory-budget.md");

    const noTitle = await writeNote(
      writeRequest({ file: "memory-budget.md", draft: { ...DRAFT, title: "  " } }),
    );
    expect(noTitle.status).toBe(400);
    expect((await json(noTitle)).problems).toEqual(["title"]);

    const badScope = await writeNote(
      writeRequest({ file: "memory-budget.md", draft: { ...DRAFT, scope: "project" } }),
    );
    expect(badScope.status).toBe(400);
    expect((await json(badScope)).problems).toEqual(["scope"]);
    resetPiWorkRuntimeState();
  });

  it("creates a note once and refuses the same file name twice", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    setMemoryEnabled(true);

    const created = await createNote(createRequest({ file: "fresh.md", draft: DRAFT }));
    expect(created.status).toBe(200);
    expect(readFileSync(join(notesDir(sandbox), "fresh.md"), "utf8")).toContain("title: 内存是唯一瓶颈");

    const duplicate = await createNote(createRequest({ file: "fresh.md", draft: DRAFT }));
    expect(duplicate.status).toBe(409);

    const invalid = await createNote(createRequest({ file: "a/b.md", draft: DRAFT }));
    expect(invalid.status).toBe(400);
    resetPiWorkRuntimeState();
  });

  it("deletes a note without touching the archive", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    setMemoryEnabled(true);
    seedNote(sandbox, "memory-budget.md");
    seedNote(sandbox, "old.md", { title: "旧结论", state: "refuted" }, true);

    const response = await deleteNote(
      new Request("http://localhost/api/memory/note?file=memory-budget.md", { method: "DELETE" }),
    );
    expect(response.status).toBe(200);

    const listed = (await json(await listNotes(listRequest()))) as {
      notes: unknown[];
      archived: { file: string }[];
    };
    expect(listed.notes).toEqual([]);
    expect(listed.archived.map((note) => note.file)).toEqual(["old.md"]);

    const missing = await deleteNote(
      new Request("http://localhost/api/memory/note?file=memory-budget.md", { method: "DELETE" }),
    );
    expect(missing.status).toBe(404);
    resetPiWorkRuntimeState();
  });

  it("writes only under notes/ and leaves a legacy index file alone", async () => {
    const sandbox = createSandbox("pi-work-memory-notes-api-");
    setMemoryEnabled(true);
    const memoryRoot = join(sandbox.dataDir, "memory");
    mkdirSync(memoryRoot, { recursive: true });
    const legacyIndex = join(memoryRoot, "INDEX.md");
    const legacyRaw = "# 记忆索引\n\n- memory-budget.md — 8G 内存\n";
    writeFileSync(legacyIndex, legacyRaw, "utf8");
    seedNote(sandbox, "memory-budget.md");

    const listed = (await json(await listNotes(listRequest()))) as { notes: { file: string }[] };
    expect(listed.notes.map((note) => note.file)).toEqual(["memory-budget.md"]);

    expect(
      (
        await deleteNote(
          new Request("http://localhost/api/memory/note?file=memory-budget.md", { method: "DELETE" }),
        )
      ).status,
    ).toBe(200);
    expect(readFileSync(legacyIndex, "utf8")).toBe(legacyRaw);

    expect((await createNote(createRequest({ file: "fresh.md", draft: DRAFT }))).status).toBe(200);
    expect(readdirSync(memoryRoot).sort()).toEqual(["INDEX.md", "notes"]);
    resetPiWorkRuntimeState();
  });
});
