import { afterEach, describe, expect, it } from "vitest";
import { createReplayRoot, removeReplayRoots, writeSessionRecord, type RecordedSession } from "./support/session-records";
import { createReplayDream, replayPlan } from "./support/dream-replay";
import {
  isArchivedMemoryFile,
  isMemoryNoteVisibleInScope,
  MEMORY_DIGEST_BUDGET,
  orderMemoryNotesForDigest,
  renderMemoryDigest,
  type MemoryNoteDraft,
} from "@/lib/shared/memory-note";
import { MEMORY_DREAM_LIMITS } from "@/lib/shared/memory-dream";

const roots: string[] = [];

afterEach(() => {
  removeReplayRoots(roots);
});

const NOTE_COUNT = 50;
const SESSION_ID = "replay-converge-01";

function fixtureSession(root: string): RecordedSession {
  return writeSessionRecord({
    root,
    sessionId: SESSION_ID,
    cwd: "/replay/project",
    updatedAt: "2026-12-20T09:00:00.000Z",
    turns: Array.from({ length: NOTE_COUNT }, (_, index) => {
      const slot = String(index + 1).padStart(2, "0");
      return {
        id: `e${slot}`,
        role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
        text: `观察 ${slot}：这台机器上第 ${slot} 件值得记住的事是构建要串行，第 ${slot} 次复现都一样。`,
        timestamp: `2026-12-20T09:${slot}:00.000Z`,
      };
    }),
  });
}

function longSummary(slot: string): string {
  return `观察 ${slot}：构建要串行跑，同时开两个会互相踩缓存，第 ${slot} 次复现仍然如此，先跑完再动别的，顺序反了会白等一轮编译与打包`;
}

function noteSet(): Record<string, MemoryNoteDraft> {
  const notes: Record<string, MemoryNoteDraft> = {};
  for (let index = 0; index < NOTE_COUNT; index += 1) {
    const slot = String(index + 1).padStart(2, "0");
    notes[`note-${slot}.md`] = {
      title: `观察 ${slot}`,
      summary: longSummary(slot),
      scope: "machine",
      state: "verified",
      checked: "2026-12-20",
      sources: [`${SESSION_ID}:e${slot}`],
      pinned: false,
      body: `第 ${slot} 条：构建串行。`,
    };
  }
  return notes;
}

describe("收敛回放", () => {
  it("把远超预算的笔记集收进预算：提要仍在 4000 字符内、归档区有内容、笔记总量不增长", async () => {
    const root = createReplayRoot("converge", roots);
    const session = fixtureSession(root);
    const h = createReplayDream({
      root,
      sessions: [session],
      notes: noteSet(),
      dream: ({ notes, cwd }) => {
        const digest = renderMemoryDigest({ notes, cwd });
        const ordered = orderMemoryNotesForDigest(
          notes.filter((note) => !isArchivedMemoryFile(note.file) && isMemoryNoteVisibleInScope(note.scope, cwd)),
        );
        const batch = ordered.slice(digest.lines.length).slice(0, MEMORY_DREAM_LIMITS.touchedNotes);
        return replayPlan({
          summary: `提要超出预算 ${digest.omitted} 条，归档最不重要的那批`,
          changes: batch.map((note) => ({
            action: "archive",
            file: note.file,
            reason: `提要排不进 ${MEMORY_DIGEST_BUDGET} 字符，先把自己收进归档区`,
          })),
        });
      },
    });

    const before = h.digest();
    const beforeBytes = h.notesBytes();
    expect(before.omitted, `夹具前置条件：提要应先超出预算，实际未列出 ${before.omitted} 条`).toBeGreaterThan(0);
    expect(h.archivedFiles(), "夹具前置条件：归档区一开始应为空").toEqual([]);

    const runs = [await h.dream()];
    while (h.digest().omitted > 0 && runs.length < 10) {
      runs.push(await h.dream());
    }

    for (const [index, run] of runs.entries()) {
      const label = `第 ${index + 1} 次整理（${run.id}）`;
      expect(["success", "unfinished"], `${label} 状态异常：${String(run.error)}`).toContain(run.status);
      if (run.status === "unfinished") {
        expect(run.error, `${label} 只应因为触碰上限而未完成，实际：${String(run.error)}`).toBe(
          "note limit reached",
        );
      }
    }
    expect(runs.length, `整理没有收敛：跑了 ${runs.length} 次提要仍未列全`).toBeLessThan(10);

    const after = h.digest();
    expect(after.text.length, `整理后提要 ${after.text.length} 字符仍超预算：${after.text}`).toBeLessThanOrEqual(
      MEMORY_DIGEST_BUDGET,
    );
    expect(after.omitted, `整理后仍有 ${after.omitted} 条未列出：${after.text}`).toBe(0);

    const archived = h.archivedFiles();
    expect(archived.length, "整理后 notes/_archive 应为空，归档没有发生").toBeGreaterThan(0);
    for (const file of archived) {
      expect(h.archivedText(file).trim().length, `归档的 ${file} 只剩空壳，正文应保留`).toBeGreaterThan(0);
    }

    const afterBytes = h.notesBytes();
    expect(afterBytes, `notes/ 总量从 ${beforeBytes} 字节涨到 ${afterBytes} 字节`).toBeLessThanOrEqual(beforeBytes);

    const recorded = runs.flatMap((run) => h.record(run).changes);
    const recordedArchives = recorded.filter((change) => change.action === "archive");
    expect(
      recordedArchives.map((change) => change.file).sort(),
      `改动单里的归档条目与磁盘上的归档不符：磁盘 ${archived.join(", ")}`,
    ).toEqual([...archived].sort());
    for (const change of recordedArchives) {
      expect(change.reason.length, `改动单里 ${change.file} 缺理由`).toBeGreaterThan(0);
    }

    for (const note of h.notes()) {
      expect(after.text.includes(note.title), `整理后仍在 notes/ 的 ${note.file} 没进提要：${after.text}`).toBe(
        true,
      );
    }
  });
});
