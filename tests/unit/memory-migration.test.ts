import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runMemoryMigration } from "@/lib/server/memory-migration";
import { parseMemoryNote } from "@/lib/shared/memory-note";

function newMemoryDir(): string {
  const dir = join(mkdtempSync(join(tmpdir(), "memory-migration-")), "memory");
  mkdirSync(dir, { recursive: true });
  return dir;
}

const INDEX_RAW = [
  "# 记忆索引",
  "",
  "## 分类目录",
  "- agent-notes.md — Agent 笔记（自旧 MEMORY.md 迁移）",
  "- user-profile.md — 用户资料（自旧 USER.md 迁移）",
  "",
  "## 用户偏好摘要",
  "（待整理：阅读明细文件后把高价值要点写入此处）",
].join("\n");

const MEMORY_RAW = ["喜欢简洁的回答", "§", "项目部署在 WSL2"].join("\n");
const USER_RAW = "用户名是 alone";

function noteFiles(memoryDir: string): string[] {
  const dir = join(memoryDir, "notes");
  return existsSync(dir) ? readdirSync(dir).sort() : [];
}

function memoryRootLeftovers(memoryDir: string): string[] {
  return readdirSync(memoryDir)
    .filter((name) => !name.startsWith("."))
    .sort();
}

function readNote(memoryDir: string, file: string) {
  return parseMemoryNote(file, readFileSync(join(memoryDir, "notes", file), "utf8")).note;
}

describe("runMemoryMigration", () => {
  it("turns every old index line into a note summary and keeps the old body", () => {
    const dir = newMemoryDir();
    writeFileSync(join(dir, "INDEX.md"), INDEX_RAW);
    writeFileSync(join(dir, "agent-notes.md"), "喜欢简洁的回答\n\n项目部署在 WSL2");
    writeFileSync(join(dir, "user-profile.md"), USER_RAW);

    runMemoryMigration(dir);

    expect(noteFiles(dir)).toEqual(["agent-notes.md", "user-profile.md"]);
    expect(readNote(dir, "agent-notes.md")).toMatchObject({
      summary: "Agent 笔记（自旧 MEMORY.md 迁移）",
      body: "喜欢简洁的回答\n\n项目部署在 WSL2",
      scope: "machine",
      state: "unverified",
    });
    expect(readNote(dir, "user-profile.md")).toMatchObject({
      summary: "用户资料（自旧 USER.md 迁移）",
      body: USER_RAW,
    });
    expect(readFileSync(join(dir, "INDEX.md.bak"), "utf8")).toBe(INDEX_RAW);
    expect(existsSync(join(dir, "INDEX.md"))).toBe(false);
    expect(readFileSync(join(dir, "agent-notes.md.bak"), "utf8")).toContain("项目部署在 WSL2");
    expect(memoryRootLeftovers(dir)).toEqual(["INDEX.md.bak", "agent-notes.md.bak", "notes", "user-profile.md.bak"]);
  });

  it("turns legacy MEMORY.md and USER.md entries into notes and archives the originals", () => {
    const dir = newMemoryDir();
    writeFileSync(join(dir, "MEMORY.md"), MEMORY_RAW);
    writeFileSync(join(dir, "USER.md"), USER_RAW);

    runMemoryMigration(dir);

    expect(noteFiles(dir)).toEqual(["memory-legacy-1.md", "memory-legacy-2.md", "user-legacy-1.md"]);
    expect(readNote(dir, "memory-legacy-1.md")).toMatchObject({
      title: "喜欢简洁的回答",
      summary: "喜欢简洁的回答",
      scope: "machine",
      body: "喜欢简洁的回答",
    });
    expect(readNote(dir, "user-legacy-1.md")).toMatchObject({ scope: "user", body: USER_RAW });
    expect(readFileSync(join(dir, "MEMORY.md.bak"), "utf8")).toBe(MEMORY_RAW);
    expect(readFileSync(join(dir, "USER.md.bak"), "utf8")).toBe(USER_RAW);
    expect(existsSync(join(dir, "MEMORY.md"))).toBe(false);
    expect(existsSync(join(dir, "USER.md"))).toBe(false);
    expect(existsSync(join(dir, "INDEX.md"))).toBe(false);
  });

  it("is idempotent: re-running writes nothing and keeps the migrated notes", () => {
    const dir = newMemoryDir();
    writeFileSync(join(dir, "INDEX.md"), INDEX_RAW);
    writeFileSync(join(dir, "MEMORY.md"), MEMORY_RAW);
    writeFileSync(join(dir, "agent-notes.md"), "旧正文");
    runMemoryMigration(dir);
    const after = [...noteFiles(dir), ...readdirSync(dir).sort()];

    runMemoryMigration(dir);
    runMemoryMigration(join(tmpdir(), "memory-migration-nonexistent"));

    expect([...noteFiles(dir), ...readdirSync(dir).sort()]).toEqual(after);
    expect(readNote(dir, "agent-notes.md")?.body).toBe("旧正文");
  });

  it("never overwrites a note the user already edited", () => {
    const dir = newMemoryDir();
    writeFileSync(join(dir, "INDEX.md"), INDEX_RAW);
    writeFileSync(join(dir, "agent-notes.md"), "旧正文");
    mkdirSync(join(dir, "notes"), { recursive: true });
    writeFileSync(join(dir, "notes", "agent-notes.md"), "人手改过的笔记");

    runMemoryMigration(dir);

    expect(readFileSync(join(dir, "notes", "agent-notes.md"), "utf8")).toBe("人手改过的笔记");
    expect(noteFiles(dir)).toEqual(["agent-notes.md", "user-profile.md"]);
  });

  it("archives legacy files that carry no entries without inventing notes", () => {
    const dir = newMemoryDir();
    writeFileSync(join(dir, "MEMORY.md"), "   ");
    writeFileSync(join(dir, "USER.md"), USER_RAW);

    runMemoryMigration(dir);

    expect(existsSync(join(dir, "MEMORY.md.bak"))).toBe(true);
    expect(existsSync(join(dir, "USER.md.bak"))).toBe(true);
    expect(noteFiles(dir)).toEqual(["user-legacy-1.md"]);
  });

  it("does nothing when there is no legacy file at all", () => {
    const dir = newMemoryDir();

    runMemoryMigration(dir);

    expect(readdirSync(dir)).toEqual([]);
  });
});
