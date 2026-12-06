import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MAX_HEAD_CONTENT_CHARS, readHeadText } from "@/lib/server/git-head-content";

let root: string;
let repo: string;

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
  root = mkdtempSync(join(tmpdir(), "git-head-content-"));
  repo = join(root, "repo");
  mkdirSync(repo);
  git(["init"]);
  git(["config", "user.email", "test@example.com"]);
  git(["config", "user.name", "Test"]);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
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

  it("returns an empty baseline for a file that HEAD does not have", async () => {
    commitFile("README.md", "hi\n");
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "new.ts"), "brand new\n");

    expect(await readHeadText(repo, "src/new.ts")).toBe("");
  });

  it("refuses paths that escape the repository", async () => {
    commitFile("README.md", "hi\n");
    writeFileSync(join(root, "secret.txt"), "top secret\n");

    expect(await readHeadText(repo, "../secret.txt")).toBeNull();
    expect(await readHeadText(repo, join(root, "secret.txt"))).toBeNull();
  });

  it("returns no baseline for a binary file", async () => {
    commitFile("data.bin", "a\0b\n");

    expect(await readHeadText(repo, "data.bin")).toBeNull();
  });

  it("returns no baseline once the committed text is beyond the size limit", async () => {
    commitFile("big.txt", `${"x".repeat(MAX_HEAD_CONTENT_CHARS)}\n`);

    expect(await readHeadText(repo, "big.txt")).toBeNull();
  });

  it("returns no baseline when the committed version cannot be read", async () => {
    commitFile("huge.txt", `${"y\n".repeat(MAX_HEAD_CONTENT_CHARS * 40)}`);

    expect(await readHeadText(repo, "huge.txt")).toBeNull();
  });

  it("returns no baseline outside a git repository", async () => {
    const plain = join(root, "plain");
    mkdirSync(plain);
    writeFileSync(join(plain, "a.txt"), "a\n");

    expect(await readHeadText(plain, "a.txt")).toBeNull();
  });
});
