import { describe, expect, it } from "vitest";
import { resolveFileLink, resolveMarkdownImageSrc } from "@/lib/shared/file-link";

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

describe("resolveMarkdownImageSrc", () => {
  it("turns an absolute file path into a file API url", () => {
    expect(resolveMarkdownImageSrc("/home/me/proj/shot.png", CWD))
      .toBe("/api/files/home/me/proj/shot.png?type=read");
  });

  it("resolves a relative path against the base dir", () => {
    expect(resolveMarkdownImageSrc("./docs/shot.png", CWD))
      .toBe("/api/files/home/me/proj/docs/shot.png?type=read");
    expect(resolveMarkdownImageSrc("shot.png", CWD))
      .toBe("/api/files/home/me/proj/shot.png?type=read");
  });

  it("encodes spaces and other unsafe segments", () => {
    expect(resolveMarkdownImageSrc("/home/me/my proj/shot 1.png"))
      .toBe("/api/files/home/me/my%20proj/shot%201.png?type=read");
  });

  it("passes through web urls and data urls", () => {
    expect(resolveMarkdownImageSrc("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(resolveMarkdownImageSrc("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(resolveMarkdownImageSrc("//cdn.example.com/a.png")).toBe("//cdn.example.com/a.png");
  });

  it("keeps an already resolved file api url", () => {
    expect(resolveMarkdownImageSrc("/api/files/home/me/proj/shot.png?type=read"))
      .toBe("/api/files/home/me/proj/shot.png?type=read");
  });

  it("supports a Windows absolute path", () => {
    expect(resolveMarkdownImageSrc("C:\\Users\\me\\shot.png"))
      .toBe("/api/files/C%3A/Users/me/shot.png?type=read");
  });

  it("leaves a relative path alone when there is no base dir", () => {
    expect(resolveMarkdownImageSrc("shot.png")).toBe("shot.png");
  });
});
