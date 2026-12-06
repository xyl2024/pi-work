import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import * as contentRoute from "@/app/api/h5/[slug]/git/content/route";
import { enableH5Entry } from "@/lib/server/open-api/credentials";

let root: string;
let repo: string;
let plain: string;
let dataDir: string;
let savedDataDir: string | undefined;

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
  dataDir = mkdtempSync(join(tmpdir(), "h5-git-content-data-"));
  process.env.PI_WORK_DATA_DIR = dataDir;

  root = mkdtempSync(join(tmpdir(), "h5-git-content-"));
  repo = join(root, "repo");
  plain = join(root, "plain");
  mkdirSync(repo);
  mkdirSync(plain);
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

function slugOf(cwd: string): string {
  const slug = enableH5Entry(cwd).h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

function contentRequest(slug: string, file?: string): Promise<Response> {
  const query = file === undefined ? "" : `?file=${encodeURIComponent(file)}`;
  return contentRoute.GET(new Request(`http://localhost/api/h5/${slug}/git/content${query}`), {
    params: Promise.resolve({ slug }),
  });
}

async function readContent(res: Response): Promise<unknown> {
  return ((await res.json()) as { content: unknown }).content;
}

describe("h5 git content route", () => {
  it("serves the committed version of a modified file", async () => {
    commitFile("src/main.ts", "export const answer = 42;\n");
    writeFileSync(join(repo, "src/main.ts"), "export const answer = 0;\n");
    const slug = slugOf(repo);

    const res = await contentRequest(slug, "src/main.ts");

    expect(res.status).toBe(200);
    expect(await readContent(res)).toBe("export const answer = 42;\n");
  });

  it("serves an empty baseline for a file HEAD does not have", async () => {
    commitFile("README.md", "hi\n");
    writeFileSync(join(repo, "brand-new.ts"), "brand new\n");
    const slug = slugOf(repo);

    expect(await readContent(await contentRequest(slug, "brand-new.ts"))).toBe("");
  });

  it("serves no baseline outside a git repository", async () => {
    writeFileSync(join(plain, "a.txt"), "a\n");
    const slug = slugOf(plain);

    const res = await contentRequest(slug, "a.txt");

    expect(res.status).toBe(200);
    expect(await readContent(res)).toBeNull();
  });

  it("refuses a path that escapes the channel cwd", async () => {
    commitFile("README.md", "hi\n");
    writeFileSync(join(root, "secret.txt"), "top secret\n");
    const slug = slugOf(repo);

    expect((await contentRequest(slug, "../secret.txt")).status).toBe(403);
    expect((await contentRequest(slug, join(root, "secret.txt"))).status).toBe(403);
  });

  it("404s for a slug whose channel is not open", async () => {
    expect((await contentRequest("nope", "a.ts")).status).toBe(404);
  });

  it("offers read access only", () => {
    expect(Object.keys(contentRoute).sort()).toEqual(["GET", "dynamic"]);
  });
});
