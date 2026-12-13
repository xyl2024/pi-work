import { describe, expect, it } from "vitest";
import { resolveFileLink, resolveImageSrc } from "@/lib/shared/file-link";

const CWD = "/home/me/proj";

describe("resolveFileLink", () => {
  it("keeps an absolute file path", () => {
    expect(resolveFileLink("/home/me/proj/app/page.tsx", CWD)).toEqual({
      path: "/home/me/proj/app/page.tsx",
      name: "page.tsx",
    });
  });

  it("resolves a cwd-relative path", () => {
    expect(resolveFileLink("app/page.tsx", CWD)).toEqual({
      path: "/home/me/proj/app/page.tsx",
      name: "page.tsx",
    });
    expect(resolveFileLink("./src/a.ts", CWD)).toEqual({
      path: "/home/me/proj/src/a.ts",
      name: "a.ts",
    });
  });

  it("folds `..` and `.` segments", () => {
    expect(resolveFileLink("../other/b.ts", "/home/me/proj/src")).toEqual({
      path: "/home/me/proj/other/b.ts",
      name: "b.ts",
    });
    expect(resolveFileLink("/home/me/./proj/../proj/x.md", CWD)).toEqual({
      path: "/home/me/proj/x.md",
      name: "x.md",
    });
  });

  it("decodes percent escapes", () => {
    expect(resolveFileLink("/home/me/my%20proj/a.ts", CWD)?.path).toBe("/home/me/my proj/a.ts");
  });

  it("parses a trailing line number", () => {
    expect(resolveFileLink("/home/me/proj/a.ts:56", CWD)).toEqual({
      path: "/home/me/proj/a.ts",
      name: "a.ts",
      line: 56,
    });
    expect(resolveFileLink("a.ts:7", CWD)).toEqual({
      path: "/home/me/proj/a.ts",
      name: "a.ts",
      line: 7,
    });
  });

  it("handles a line number together with a fragment and percent escapes", () => {
    expect(resolveFileLink("/home/me/my%20proj/a.ts:12#L20", CWD)).toEqual({
      path: "/home/me/my proj/a.ts",
      name: "a.ts",
      line: 12,
    });
    expect(resolveFileLink("C:\\Users\\me\\a.ts:3", CWD)).toEqual({
      path: "C:/Users/me/a.ts",
      name: "a.ts",
      line: 3,
    });
  });

  it("ignores a colon that is not followed by a line number", () => {
    expect(resolveFileLink("/home/me/proj/a:b.ts", CWD)?.line).toBeUndefined();
    expect(resolveFileLink("/home/me/proj/a.ts:0", CWD)).toEqual({
      path: "/home/me/proj/a.ts:0",
      name: "a.ts:0",
    });
  });

  it("drops a fragment", () => {
    expect(resolveFileLink("/home/me/proj/README.md#usage", CWD)).toEqual({
      path: "/home/me/proj/README.md",
      name: "README.md",
    });
  });

  it("accepts a Windows absolute path", () => {
    expect(resolveFileLink("C:\\Users\\me\\a.ts", CWD)?.path).toBe("C:/Users/me/a.ts");
  });

  it("leaves external schemes, fragments and queries alone", () => {
    expect(resolveFileLink("https://example.com/docs", CWD)).toBeNull();
    expect(resolveFileLink("http://example.com/a", CWD)).toBeNull();
    expect(resolveFileLink("mailto:me@example.com", CWD)).toBeNull();
    expect(resolveFileLink("data:text/plain,hi", CWD)).toBeNull();
    expect(resolveFileLink("file:///home/me/a.ts", CWD)).toBeNull();
    expect(resolveFileLink("#section", CWD)).toBeNull();
    expect(resolveFileLink("?session=1", CWD)).toBeNull();
    expect(resolveFileLink("//example.com/x", CWD)).toBeNull();
  });

  it("cannot resolve a relative path without a cwd", () => {
    expect(resolveFileLink("app/page.tsx", null)).toBeNull();
    expect(resolveFileLink("app/page.tsx", undefined)).toBeNull();
  });

  it("is null for empty hrefs", () => {
    expect(resolveFileLink("", CWD)).toBeNull();
    expect(resolveFileLink("   ", CWD)).toBeNull();
    expect(resolveFileLink(null, CWD)).toBeNull();
  });
});

describe("resolveImageSrc", () => {
  it("turns an absolute file path into a file API url", () => {
    expect(resolveImageSrc("/home/me/proj/shot.png", CWD)).toBe("/api/files/home/me/proj/shot.png?type=read");
  });

  it("resolves a relative path against the base dir", () => {
    expect(resolveImageSrc("./docs/shot.png", CWD)).toBe("/api/files/home/me/proj/docs/shot.png?type=read");
    expect(resolveImageSrc("shot.png", CWD)).toBe("/api/files/home/me/proj/shot.png?type=read");
  });

  it("encodes spaces and other unsafe segments", () => {
    expect(resolveImageSrc("/home/me/my proj/shot 1.png")).toBe("/api/files/home/me/my%20proj/shot%201.png?type=read");
  });

  it("passes through web urls and data urls", () => {
    expect(resolveImageSrc("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(resolveImageSrc("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(resolveImageSrc("//cdn.example.com/a.png")).toBe("//cdn.example.com/a.png");
  });

  it("keeps an already resolved file api url", () => {
    expect(resolveImageSrc("/api/files/home/me/proj/shot.png?type=read")).toBe(
      "/api/files/home/me/proj/shot.png?type=read",
    );
  });

  it("supports a Windows absolute path", () => {
    expect(resolveImageSrc("C:\\Users\\me\\shot.png")).toBe("/api/files/C%3A/Users/me/shot.png?type=read");
  });

  it("unwraps a file url", () => {
    expect(resolveImageSrc("file:///home/me/proj/shot.png", CWD)).toBe("/api/files/home/me/proj/shot.png?type=read");
    expect(resolveImageSrc("file://localhost/home/me/proj/shot.png", CWD)).toBe(
      "/api/files/home/me/proj/shot.png?type=read",
    );
    expect(resolveImageSrc("file:///C:/Users/me/shot.png")).toBe("/api/files/C%3A/Users/me/shot.png?type=read");
  });

  it("leaves a relative path alone when there is no base dir", () => {
    expect(resolveImageSrc("shot.png")).toBe("shot.png");
  });
});
