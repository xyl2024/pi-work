import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DESKTOP_FILE_ACCESS } from "@/lib/client/file-access";
import { createH5FileAccess } from "@/lib/client/h5-file-access";

let requested: string[] = [];
const originalFetch = globalThis.fetch;

function stubFetch(body: unknown): void {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requested.push(String(input));
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

beforeEach(() => {
  requested = [];
  stubFetch({ entries: [], content: "x", size: 1 });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("h5 file access", () => {
  it("is read only", async () => {
    const access = createH5FileAccess("slug-1");

    expect(access.readOnly).toBe(true);
    await expect(access.writeText("src/a.ts", "x")).rejects.toThrow("read_only");
  });

  it("lists a directory through the h5 route, rooted at the channel cwd", async () => {
    const access = createH5FileAccess("slug-1");

    await access.listDir("/src/nested");
    await access.listDir("/");

    expect(requested).toEqual([
      "/api/h5/slug-1/files?path=src%2Fnested",
      "/api/h5/slug-1/files?path=",
    ]);
  });

  it("serves file content and images through the h5 route", () => {
    const access = createH5FileAccess("slug-1");

    expect(access.readUrl("/assets/logo.png")).toBe(
      "/api/h5/slug-1/file?path=assets%2Flogo.png&type=read",
    );
    expect(access.readUrl("/assets/logo.png", 3)).toBe(
      "/api/h5/slug-1/file?path=assets%2Flogo.png&type=read&v=3",
    );
    expect(access.watchUrl("/README.md")).toBe(
      "/api/h5/slug-1/file?path=README.md&type=watch",
    );
  });

  it("reads diffs and repository status through the h5 route", async () => {
    const access = createH5FileAccess("slug-1");

    await access.loadFileDiff("/", "src/a.ts", true);
    await access.loadGitStatus("/", false);

    expect(requested).toEqual([
      "/api/h5/slug-1/git/diff?file=src%2Fa.ts&staged=1",
      "/api/h5/slug-1/git",
    ]);
  });

  it("reads the HEAD baseline through the h5 route, rooted at the channel cwd", async () => {
    const access = createH5FileAccess("slug-1");

    expect(await access.readHeadText(null, "/src/a.ts")).toBe("x");

    expect(requested).toEqual(["/api/h5/slug-1/git/content?file=src%2Fa.ts"]);
  });
});

describe("desktop file access", () => {
  it("stays writable and keeps the desktop routes", async () => {
    expect(DESKTOP_FILE_ACCESS.readOnly).toBe(false);
    expect(DESKTOP_FILE_ACCESS.readUrl("/work/demo/a.ts")).toBe(
      "/api/files/work/demo/a.ts?type=read",
    );

    await DESKTOP_FILE_ACCESS.listDir("/work/demo");

    expect(requested).toEqual(["/api/files/work/demo?type=list"]);
  });

  it("reads the HEAD baseline through the desktop route and skips a missing cwd", async () => {
    expect(await DESKTOP_FILE_ACCESS.readHeadText("/work/demo", "/work/demo/src/a.ts")).toBe("x");
    expect(await DESKTOP_FILE_ACCESS.readHeadText(null, "/work/demo/src/a.ts")).toBeNull();

    expect(requested).toEqual([
      "/api/git/content?cwd=%2Fwork%2Fdemo&file=%2Fwork%2Fdemo%2Fsrc%2Fa.ts",
    ]);
  });
});
