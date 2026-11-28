import { describe, expect, it } from "vitest";
import {
  filterMemoryFiles,
  isAllowedMemoryFileName,
  memoryCategoryFileName,
  parseMemoryIndexDescriptions,
  removeMemoryIndexEntry,
} from "@/lib/shared/memory-main-view";

describe("parseMemoryIndexDescriptions", () => {
  it("extracts the registered description per category file", () => {
    const descriptions = parseMemoryIndexDescriptions(
      [
        "# 记忆索引",
        "",
        "## 分类目录",
        "- agent-notes.md — Agent 工作笔记",
        "- user-profile.md — 用户资料与偏好",
        "",
        "## 用户偏好摘要",
        "（待整理）",
      ].join("\n"),
    );
    expect(descriptions).toEqual({
      "agent-notes.md": "Agent 工作笔记",
      "user-profile.md": "用户资料与偏好",
    });
  });

  it("returns an empty map for an empty or header-only index", () => {
    expect(parseMemoryIndexDescriptions("")).toEqual({});
    expect(parseMemoryIndexDescriptions("# 记忆索引\n\n（暂无分类）")).toEqual({});
  });
});

describe("isAllowedMemoryFileName", () => {
  it("accepts one-level md names", () => {
    expect(isAllowedMemoryFileName("agent-notes.md")).toBe(true);
    expect(isAllowedMemoryFileName("INDEX.md")).toBe(true);
  });

  it("rejects traversal, nesting, absolute paths and non-md suffixes", () => {
    expect(isAllowedMemoryFileName("../config.yaml")).toBe(false);
    expect(isAllowedMemoryFileName("a/b.md")).toBe(false);
    expect(isAllowedMemoryFileName("/etc/passwd")).toBe(false);
    expect(isAllowedMemoryFileName("notes.txt")).toBe(false);
    expect(isAllowedMemoryFileName("..")).toBe(false);
    expect(isAllowedMemoryFileName(".md")).toBe(false);
    expect(isAllowedMemoryFileName("a\\b.md")).toBe(false);
  });
});

describe("memoryCategoryFileName", () => {
  it("trims the typed name and appends the md suffix", () => {
    expect(memoryCategoryFileName("  user-notes ")).toBe("user-notes.md");
    expect(memoryCategoryFileName("user-notes.md")).toBe("user-notes.md");
  });

  it("rejects blank and disallowed names", () => {
    expect(memoryCategoryFileName("")).toBeNull();
    expect(memoryCategoryFileName("   ")).toBeNull();
    expect(memoryCategoryFileName("a/b")).toBeNull();
    expect(memoryCategoryFileName("../secret")).toBeNull();
    expect(memoryCategoryFileName(".md")).toBeNull();
  });
});

describe("removeMemoryIndexEntry", () => {
  const INDEX = [
    "# 记忆索引",
    "",
    "## 分类目录",
    "- agent-notes.md — Agent 工作笔记",
    "- user-profile.md — 用户资料与偏好",
    "",
    "## 用户偏好摘要",
    "（待整理）",
  ].join("\n");

  it("removes the registered line for the deleted file and keeps the rest", () => {
    expect(removeMemoryIndexEntry(INDEX, "agent-notes.md")).toBe(
      [
        "# 记忆索引",
        "",
        "## 分类目录",
        "- user-profile.md — 用户资料与偏好",
        "",
        "## 用户偏好摘要",
        "（待整理）",
      ].join("\n"),
    );
  });

  it("removes the last registered line without leaving a trailing blank hole", () => {
    const index = [
      "# 记忆索引",
      "",
      "## 分类目录",
      "- user-profile.md — 用户资料与偏好",
      "",
      "## 用户偏好摘要",
    ].join("\n");
    expect(removeMemoryIndexEntry(index, "user-profile.md")).toBe(
      ["# 记忆索引", "", "## 分类目录", "", "## 用户偏好摘要"].join("\n"),
    );
  });

  it("leaves the index unchanged when the file is not registered", () => {
    expect(removeMemoryIndexEntry(INDEX, "missing.md")).toBe(INDEX);
    expect(removeMemoryIndexEntry("", "agent-notes.md")).toBe("");
  });

  it("does not remove lines for similarly named files", () => {
    const index = [
      "- notes.md — 相似名",
      "- agent-notes.md — 目标",
    ].join("\n");
    expect(removeMemoryIndexEntry(index, "agent-notes.md")).toBe("- notes.md — 相似名");
  });
});

describe("filterMemoryFiles", () => {
  const files = [
    { file: "INDEX.md", isIndex: true, mtime: "", description: "" },
    { file: "agent-notes.md", isIndex: false, mtime: "", description: "Agent 工作笔记" },
    { file: "user-profile.md", isIndex: false, mtime: "", description: "用户资料与偏好" },
  ];

  it("keeps everything for an empty query", () => {
    expect(filterMemoryFiles(files, "  ")).toEqual(files);
  });

  it("matches the file name and the registered description", () => {
    expect(filterMemoryFiles(files, "AGENT").map((entry) => entry.file)).toEqual(["agent-notes.md"]);
    expect(filterMemoryFiles(files, "偏好").map((entry) => entry.file)).toEqual(["user-profile.md"]);
  });

  it("returns nothing when no file matches", () => {
    expect(filterMemoryFiles(files, "nope")).toEqual([]);
  });
});
