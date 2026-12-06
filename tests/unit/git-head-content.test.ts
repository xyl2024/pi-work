import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readHeadText } from "@/lib/server/git-head-content";
import { GIT_MAX_BUFFER_BYTES } from "@/lib/server/git-diff";
import { FILE_VIEWER_DEFAULT_MAX_SIZE_MB } from "@/lib/shared/file-viewer-limits";

let root: string;
let repo: string;
let dataDir: string;
let savedDataDir: string | undefined;

const TEXT_LIMIT_CHARS = FILE_VIEWER_DEFAULT_MAX_SIZE_MB.text * 1024 * 1024;

function git(args: string[]): void {
  execFileSync("git", args, { cwd: repo, stdio: "ignore" });
}

function commitFile(rel: string, content: string): void {
  const abs = join(repo, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
  git(["add", rel]);
  git(["commit", "-m", `add ${rel}`]);
}

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "git-head-content-data-"));
  process.env.PI_WORK_DATA_DIR = dataDir;

  root = mkdtempSync(join(tmpdir(), "git-head-content-"));
  repo = join(root, "repo");
  mkdirSync(repo);
  git(["init"]);
  git(["config", "user.email", "test@example.com"]);
  git(["config", "user.name", "Test"]);
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(root, { recursive: true, force: true });
  rmSync(dataDir, { recursive: true, force: true });
});

describe("readHeadText", () => {
  it("reads the committed version while the worktree holds something else", async () => {
    commitFile("src/main.ts", "export const answer = 42;\n");
    writeFileSync(join(repo, "src/main.ts"), "export const answer = 0;\nexport const extra = 1;\n");

    expect(await readHeadText(repo, "src/main.ts")).toBe("export const answer = 42;\n");
  });

  it("accepts an absolute path inside the repository", async () => {
    commitFile("src/main.ts", "a\n");

    expect(await readHeadText(repo, join(repo, "src", "main.ts"))).toBe("a\n");
  });

  it("resolves a relative path against the caller cwd, not the repository root", async () => {
    commitFile("src/main.ts", "from root\n");
    commitFile("sub/src/main.ts", "from sub\n");

    expect(await readHeadText(join(repo, "sub"), "src/main.ts")).toBe("from sub\n");
    expect(await readHeadText(repo, "src/main.ts")).toBe("from root\n");
  });

  it("treats a cwd-relative path missing from HEAD as a new file even when the root has it", async () => {
    commitFile("src/main.ts", "from root\n");
    mkdirSync(join(repo, "sub", "src"), { recursive: true });
    writeFileSync(join(repo, "sub", "src", "main.ts"), "from sub\n");

    expect(await readHeadText(join(repo, "sub"), "src/main.ts")).toBe("");
  });

  it("returns an empty baseline for a file that HEAD does not have", async () => {
    commitFile("README.md", "hi\n");
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "new.ts"), "brand new\n");

    expect(await readHeadText(repo, "src/new.ts")).toBe("");
  });

  it("refuses paths that escape the repository", async () => {
    commitFile("README.md", "hi\n");
    mkdirSync(join(repo, "sub"));
    writeFileSync(join(root, "secret.txt"), "top secret\n");

    expect(await readHeadText(repo, "../secret.txt")).toBeNull();
    expect(await readHeadText(repo, join(root, "secret.txt"))).toBeNull();
    expect(await readHeadText(join(repo, "sub"), "../../secret.txt")).toBeNull();
  });

  it("returns no baseline for a binary file", async () => {
    commitFile("data.bin", "a\0b\n");

    expect(await readHeadText(repo, "data.bin")).toBeNull();
  });

  it("keeps the baseline for a large text file the preview can still open", async () => {
    const line = `${"-".repeat(600)} one line changed\n`;
    commitFile("big.txt", line.repeat(Math.floor(TEXT_LIMIT_CHARS / line.length)));

    expect(await readHeadText(repo, "big.txt")).toContain("one line changed");
  });

  it("returns no baseline once the committed text is beyond the text preview limit", async () => {
    commitFile("big.txt", `${"x".repeat(TEXT_LIMIT_CHARS)}\n`);

    expect(await readHeadText(repo, "big.txt")).toBeNull();
  });

  it("returns no baseline when the committed version cannot be read", async () => {
    commitFile("huge.txt", "y\n".repeat(Math.ceil(GIT_MAX_BUFFER_BYTES * 0.75)));

    expect(await readHeadText(repo, "huge.txt")).toBeNull();
  });

  it("returns no baseline outside a git repository", async () => {
    const plain = join(root, "plain");
    mkdirSync(plain);
    writeFileSync(join(plain, "a.txt"), "a\n");

    expect(await readHeadText(plain, "a.txt")).toBeNull();
  });
});
