import { mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listMemoryNotes, readMemoryNote, writeMemoryNote } from "@/lib/server/memory-notes";
import { serializeMemoryNote, type MemoryNoteDraft } from "@/lib/shared/memory-note";

function newNotesDir(): string {
  const dir = join(mkdtempSync(join(tmpdir(), "memory-notes-")), "notes");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function draft(overrides: Partial<MemoryNoteDraft> = {}): MemoryNoteDraft {
  return {
    title: "内存是唯一瓶颈",
    summary: "8G 内存，重活先看内存再动手",
    scope: "machine",
    state: "verified",
    checked: "2026-12-06",
    sources: ["01a24ab9-0000-7000-8000-000000000000:7fbad798"],
    pinned: false,
    body: "本机只有 8G 内存。",
    ...overrides,
  };
}

describe("memory note files", () => {
  it("lists parsed notes and ignores the archive directory", () => {
    const dir = newNotesDir();
    writeFileSync(join(dir, "bottleneck.md"), serializeMemoryNote(draft()));
    writeFileSync(join(dir, "notes.txt"), "not markdown");
    mkdirSync(join(dir, "_archive"), { recursive: true });
    writeFileSync(join(dir, "_archive", "old.md"), serializeMemoryNote(draft({ title: "归档", state: "refuted" })));

    const listing = listMemoryNotes(dir);

    expect(listing.notes.map((note) => note.file)).toEqual(["bottleneck.md"]);
    expect(listing.diagnostics).toEqual([]);
  });

  it("reports unreadable notes instead of failing the listing", () => {
    const dir = newNotesDir();
    writeFileSync(join(dir, "broken.md"), "没有 frontmatter");

    const listing = listMemoryNotes(dir);

    expect(listing.notes).toEqual([]);
    expect(listing.diagnostics.join("\n")).toContain("broken.md");
  });

  it("reads a note with its mtime and refuses names outside the notes directory", () => {
    const dir = newNotesDir();
    writeFileSync(join(dir, "bottleneck.md"), serializeMemoryNote(draft()));

    const read = readMemoryNote("bottleneck.md", dir);

    expect(read?.content).toContain("title: 内存是唯一瓶颈");
    expect(Number.isNaN(Date.parse(read!.mtime))).toBe(false);
    expect(readMemoryNote("../bottleneck.md", dir)).toBeNull();
    expect(readMemoryNote("missing.md", dir)).toBeNull();
  });

  it("writes atomically and reports a conflict with the disk content when mtime moved", () => {
    const dir = newNotesDir();
    writeFileSync(join(dir, "bottleneck.md"), serializeMemoryNote(draft()));
    const opened = readMemoryNote("bottleneck.md", dir)!;
    const written = writeMemoryNote(
      "bottleneck.md",
      serializeMemoryNote(draft({ summary: "我的改动" })),
      {
        openedMtime: opened.mtime,
      },
      dir,
    );

    expect(written?.status).toBe("written");
    expect(readFileSync(join(dir, "bottleneck.md"), "utf8")).toContain("我的改动");

    const nudged = new Date(Date.parse(opened.mtime) + 5_000);
    utimesSync(join(dir, "bottleneck.md"), nudged, nudged);

    const stale = writeMemoryNote(
      "bottleneck.md",
      serializeMemoryNote(draft({ summary: "别人的改动" })),
      {
        openedMtime: opened.mtime,
      },
      dir,
    );

    expect(stale).toMatchObject({ status: "conflict" });
    expect(stale?.status === "conflict" && stale.content).toContain("我的改动");

    const forced = writeMemoryNote(
      "bottleneck.md",
      serializeMemoryNote(draft({ summary: "强制覆盖" })),
      { openedMtime: opened.mtime, force: true },
      dir,
    );
    expect(forced?.status).toBe("written");
    expect(readdirSync(dir)).toEqual(["bottleneck.md"]);
  });
});
