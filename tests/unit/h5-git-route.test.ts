import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gitMocks = vi.hoisted(() => ({ getRepoStatus: vi.fn(), getFileDiff: vi.fn() }));

vi.mock("@/lib/server/git-diff", () => ({
  getRepoStatus: gitMocks.getRepoStatus,
  getFileDiff: gitMocks.getFileDiff,
}));

import * as gitRoute from "@/app/api/h5/[slug]/git/route";
import * as gitDiffRoute from "@/app/api/h5/[slug]/git/diff/route";
import { enableH5Entry } from "@/lib/server/open-api/credentials";

const STATUS = {
  repoRoot: "/work/demo",
  cwdRelToRepo: ".",
  branch: "main",
  files: [
    { path: "src/main.ts", status: "M", hasStaged: false, hasUnstaged: true, additions: 3, deletions: 1 },
  ],
};

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-git-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  gitMocks.getRepoStatus.mockReset().mockResolvedValue(STATUS);
  gitMocks.getFileDiff.mockReset().mockResolvedValue({ diff: "@@ -1 +1 @@", truncated: false });
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function slugOf(cwd: string): string {
  const slug = enableH5Entry(cwd).h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

function statusRequest(slug: string): Promise<Response> {
  return gitRoute.GET(new Request(`http://localhost/api/h5/${slug}/git`), {
    params: Promise.resolve({ slug }),
  });
}

function diffRequest(slug: string, query: string): Promise<Response> {
  return gitDiffRoute.GET(new Request(`http://localhost/api/h5/${slug}/git/diff?${query}`), {
    params: Promise.resolve({ slug }),
  });
}

describe("h5 git routes", () => {
  it("reports the changes of the channel cwd", async () => {
    const slug = slugOf("/work/demo");

    const res = await statusRequest(slug);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(STATUS);
    expect(gitMocks.getRepoStatus).toHaveBeenCalledWith("/work/demo", { force: false });
  });

  it("reads a file diff from the channel cwd repository", async () => {
    const slug = slugOf("/work/demo");

    const res = await diffRequest(slug, "file=src%2Fmain.ts&staged=1");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ diff: "@@ -1 +1 @@", truncated: false });
    expect(gitMocks.getFileDiff).toHaveBeenCalledWith("/work/demo", "src/main.ts", true);
  });

  it("refuses a diff path that escapes the repository", async () => {
    const slug = slugOf("/work/demo");

    const outside = await diffRequest(slug, "file=..%2Fsecret.txt");
    const absolute = await diffRequest(slug, "file=%2Fetc%2Fpasswd");

    expect(outside.status).toBe(403);
    expect(absolute.status).toBe(403);
    expect(gitMocks.getFileDiff).not.toHaveBeenCalled();
  });

  it("404s for a slug whose channel is not open", async () => {
    expect((await statusRequest("nope")).status).toBe(404);
    expect((await diffRequest("nope", "file=a.ts")).status).toBe(404);
  });

  it("offers read access only", () => {
    expect(Object.keys(gitRoute).sort()).toEqual(["GET", "dynamic"]);
    expect(Object.keys(gitDiffRoute).sort()).toEqual(["GET", "dynamic"]);
  });
});
