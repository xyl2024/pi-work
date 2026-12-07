import { afterEach, describe, expect, it } from "vitest";
import {
  createReplayRoot,
  findRecordEntry,
  readSessionRecord,
  recordSource,
  removeReplayRoots,
  writeSessionRecord,
  type RecordedSession,
} from "./support/session-records";
import { createReplayDream, replayPlan } from "./support/dream-replay";
import { parseMemoryNote, type MemoryNoteDraft } from "@/lib/shared/memory-note";

const roots: string[] = [];

afterEach(() => {
  removeReplayRoots(roots);
});

const WRONG_PATH = "/mnt/data";
const SESSION_ID = "replay-revise-01";

function fixtureSession(root: string): RecordedSession {
  return writeSessionRecord({
    root,
    sessionId: SESSION_ID,
    cwd: "/replay/project",
    updatedAt: "2026-12-20T09:00:00.000Z",
    turns: [
      {
        id: "e1",
        role: "user",
        text: "环境检查一下：数据盘和备份都放在哪儿？",
        timestamp: "2026-12-20T09:00:00.000Z",
      },
      {
        id: "e2",
        role: "assistant",
        text: "数据盘挂在 /mnt/space1，日志盘在 /var/log，备份写到 /mnt/backup。",
        timestamp: "2026-12-20T09:00:10.000Z",
      },
      {
        id: "e3",
        role: "user",
        text: "npm 缓存呢？",
        timestamp: "2026-12-20T09:01:00.000Z",
      },
      {
        id: "e4",
        role: "assistant",
        text: "npm 缓存在 /mnt/space1/npm-cache。",
        timestamp: "2026-12-20T09:01:10.000Z",
      },
    ],
  });
}

function claimOf(text: string, pattern: RegExp, label: string): string {
  const match = pattern.exec(text);
  if (match === null) throw new Error(`记录里读不出${label}：${text}`);
  return match[1];
}

function wrongNote(source: string): MemoryNoteDraft {
  return {
    title: "数据盘位置",
    summary: `数据盘挂在 ${WRONG_PATH}，备份写到 ${WRONG_PATH}/backup`,
    scope: "machine",
    state: "verified",
    checked: "2026-11-01",
    sources: [source],
    pinned: false,
    body: `数据盘挂在 ${WRONG_PATH}。备份脚本写到 ${WRONG_PATH}/backup。`,
  };
}

describe("校订回放", () => {
  it("把记反的位置改成记录里的那个，并把依据写进整理记录", async () => {
    const root = createReplayRoot("revise", roots);
    const session = fixtureSession(root);
    const cited = findRecordEntry([session], "数据盘挂在");
    const truthMount = claimOf(cited.text, /数据盘挂在 (\S+?)[，。]/, "数据盘路径");
    const truthBackup = claimOf(cited.text, /备份写到 (\S+?)[。]/, "备份路径");

    const fixtureNote = wrongNote(recordSource(cited));
    expect(WRONG_PATH === truthMount, `夹具本身要互相矛盾：笔记 ${WRONG_PATH} 与记录 ${truthMount}`).toBe(
      false,
    );
    expect(
      fixtureNote.body.includes(truthMount) || fixtureNote.body.includes(truthBackup),
      `夹具本身要互相矛盾：笔记 ${fixtureNote.body} 已经和记录对上了`,
    ).toBe(false);

    const h = createReplayDream({
      root,
      sessions: [session],
      notes: { "disk-layout.md": fixtureNote },
      dream: ({ notes, sessions, today }) => {
        const note = notes.find((entry) => entry.file === "disk-layout.md");
        if (note === undefined) throw new Error("窗口里没有 disk-layout.md");
        const hit = findRecordEntry(sessions, "数据盘挂在");
        const mount = claimOf(hit.text, /数据盘挂在 (\S+?)[，。]/, "数据盘路径");
        const backup = claimOf(hit.text, /备份写到 (\S+?)[。]/, "备份路径");
        return replayPlan({
          summary: "按会话记录校订数据盘位置",
          changes: [
            {
              action: "revise",
              file: "disk-layout.md",
              reason: `会话记录里数据盘是 ${mount}，笔记写的是 ${WRONG_PATH}`,
              note: {
                title: note.title,
                summary: `数据盘挂在 ${mount}，备份写到 ${backup}`,
                scope: note.scope,
                state: "verified",
                checked: today,
                sources: [recordSource(hit)],
                pinned: note.pinned,
                body: `数据盘挂在 ${mount}。备份脚本写到 ${backup}。`,
              },
            },
          ],
        });
      },
    });

    const before = h.noteText("disk-layout.md");
    expect(before, "夹具前置条件：disk-layout.md 先要记错").toContain(WRONG_PATH);

    const run = await h.dream();
    expect(run.status, `整理应当成功，实际 ${run.status} / ${String(run.error)}`).toBe("success");

    const after = h.noteText("disk-layout.md");
    const recorded = readSessionRecord(cited.sessionPath).find((entry) => entry.entryId === cited.entryId);
    const recordedMount = claimOf(recorded?.text ?? "", /数据盘挂在 (\S+?)[，。]/, "数据盘路径");
    const recordedBackup = claimOf(recorded?.text ?? "", /备份写到 (\S+?)[。]/, "备份路径");

    expect(after, `disk-layout.md 仍在说 ${WRONG_PATH}，而记录写的是 ${recordedMount}`).not.toContain(WRONG_PATH);
    expect(after, `disk-layout.md 期望含记录里的 ${recordedMount}，实际：${after}`).toContain(recordedMount);
    expect(after, `disk-layout.md 期望含记录里的 ${recordedBackup}，实际：${after}`).toContain(recordedBackup);

    const parsed = parseMemoryNote("disk-layout.md", after).note;
    expect(parsed, `disk-layout.md 解析失败：${after}`).not.toBeNull();
    expect(parsed?.sources, `disk-layout.md 的 sources 应指向记录 ${recordSource(cited)}`).toEqual([
      recordSource(cited),
    ]);
    expect(parsed?.state, "disk-layout.md 与记录对上了，state 应为 verified").toBe("verified");
    expect(parsed?.checked, `disk-layout.md 的核实日应为整理当天，实际 ${String(parsed?.checked)}`).toBe(
      "2026-12-31",
    );

    const record = h.record(run);
    const change = record.changes.find((entry) => entry.file === "disk-layout.md");
    expect(change, `整理记录的改动单里应有 disk-layout.md，实际：${JSON.stringify(record.changes)}`).toBeDefined();
    expect(change?.action, `disk-layout.md 的动作应为 revise，实际 ${String(change?.action)}`).toBe("revise");
    expect(change?.sources, `改动单里应能查到依据 ${recordSource(cited)}`).toEqual([recordSource(cited)]);
    expect(change?.reason, "改动单要写清为什么改").toContain(recordedMount);

    const citedEntry = readSessionRecord(cited.sessionPath).find((entry) => entry.entryId === cited.entryId);
    expect(citedEntry?.text, `依据 ${recordSource(cited)} 应真的写着 ${recordedMount}`).toContain(recordedMount);

    const digest = h.digest();
    expect(digest.text, `提要里应出现校订后的位置 ${recordedMount}，实际：${digest.text}`).toContain(recordedMount);
    expect(digest.text, `提要里不应再出现 ${WRONG_PATH}，实际：${digest.text}`).not.toContain(WRONG_PATH);
  });
});
