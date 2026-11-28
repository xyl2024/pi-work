import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import * as filesRoute from "@/app/api/h5/[slug]/files/route";
import * as fileRoute from "@/app/api/h5/[slug]/file/route";
import { enableH5Entry } from "@/lib/server/open-api/credentials";

let root: string;
let cwd: string;
let outside: string;
let savedDataDir: string | undefined;
let dataDir: string;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-files-data-"));
  process.env.PI_WORK_DATA_DIR = dataDir;

  root = mkdtempSync(join(tmpdir(), "h5-files-"));
  cwd = join(root, "project");
  outside = join(root, "outside");
  mkdirSync(cwd);
  mkdirSync(outside);
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src", "main.ts"), "export const answer = 42;\n");
  writeFileSync(join(cwd, "README.md"), "# project\n");
  writeFileSync(join(outside, "secret.txt"), "top secret\n");
  mkdirSync(join(cwd, "node_modules"));
  writeFileSync(join(cwd, "node_modules", "dep.js"), "module.exports = 1;\n");
});

afterEach(() => {
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(root, { recursive: true, force: true });
  rmSync(dataDir, { recursive: true, force: true });
});

function slugOf(): string {
  const slug = enableH5Entry(cwd).h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

function listRequest(slug: string, path?: string): Promise<Response> {
  const query = path === undefined ? "" : `?path=${encodeURIComponent(path)}`;
  return filesRoute.GET(new Request(`http://localhost/api/h5/${slug}/files${query}`), {
    params: Promise.resolve({ slug }),
  });
}

function readRequest(slug: string, path: string): Promise<Response> {
  return fileRoute.GET(
    new Request(`http://localhost/api/h5/${slug}/file?path=${encodeURIComponent(path)}`),
    { params: Promise.resolve({ slug }) },
  );
}

describe("h5 files route", () => {
  it("lists the cwd itself by default", async () => {
    const slug = slugOf();

    const body = await (await listRequest(slug)).json();

    expect(body.entries.map((entry: { name: string }) => entry.name)).toEqual([
      "src",
      "README.md",
    ]);
  });

  it("lists a nested directory of the cwd", async () => {
    const slug = slugOf();

    const body = await (await listRequest(slug, "src")).json();

    expect(body.entries).toEqual([
      expect.objectContaining({ name: "main.ts", isDir: false }),
    ]);
  });

  it("never lists beyond the cwd", async () => {
    const slug = slugOf();

    const res = await listRequest(slug, "..");

    expect(res.status).toBe(403);
  });

  it("rejects an absolute path", async () => {
    const slug = slugOf();

    const res = await listRequest(slug, outside);

    expect(res.status).toBe(403);
  });

  it("rejects a relative path that climbs out of the cwd", async () => {
    const slug = slugOf();

    const res = await readRequest(slug, "../outside/secret.txt");

    expect(res.status).toBe(403);
  });

  it("rejects a symlink pointing outside the cwd", async () => {
    const slug = slugOf();
    symlinkSync(outside, join(cwd, "escape"));

    const list = await listRequest(slug, "escape");
    const read = await readRequest(slug, "escape/secret.txt");

    expect(list.status).toBe(403);
    expect(read.status).toBe(403);
  });

  it("reads a file inside the cwd", async () => {
    const slug = slugOf();

    const res = await readRequest(slug, "src/main.ts");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      content: "export const answer = 42;\n",
      language: "typescript",
    });
  });

  it("404s for a path that does not exist", async () => {
    const slug = slugOf();

    expect((await readRequest(slug, "src/missing.ts")).status).toBe(404);
    expect((await listRequest(slug, "missing")).status).toBe(404);
  });

  it("404s for a slug whose channel is not open", async () => {
    expect((await listRequest("nope")).status).toBe(404);
    expect((await readRequest("nope", "README.md")).status).toBe(404);
  });

  it("offers read access only", () => {
    expect(Object.keys(filesRoute).sort()).toEqual(["GET", "dynamic"]);
    expect(Object.keys(fileRoute).sort()).toEqual(["GET", "dynamic"]);
  });
});
