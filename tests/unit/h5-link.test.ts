import { describe, expect, it } from "vitest";
import {
  h5IframeSnippet,
  h5Path,
  isH5ApiPath,
  isH5PagePath,
  parseH5ApiPath,
  parseH5Path,
} from "@/lib/shared/h5-link";

describe("h5Path", () => {
  it("builds the H5 route for a slug", () => {
    expect(h5Path("abc-123_X")).toBe("/h5/abc-123_X");
  });
});

describe("parseH5Path", () => {
  it("reads the slug from an H5 path", () => {
    expect(parseH5Path("/h5/abc-123_X")).toBe("abc-123_X");
  });

  it("rejects every other path", () => {
    expect(parseH5Path("/h5")).toBeNull();
    expect(parseH5Path("/h5/")).toBeNull();
    expect(parseH5Path("/h5/a/b")).toBeNull();
    expect(parseH5Path("/h5/a/")).toBeNull();
    expect(parseH5Path("/api/h5/a")).toBeNull();
    expect(parseH5Path("/")).toBeNull();
  });

  it("rejects a slug with characters outside the slug alphabet", () => {
    expect(parseH5Path("/h5/a.b")).toBeNull();
    expect(parseH5Path("/h5/a%2Fb")).toBeNull();
    expect(parseH5Path("/h5/a b")).toBeNull();
  });
});

describe("parseH5ApiPath", () => {
  it("reads the slug from an H5 data path", () => {
    expect(parseH5ApiPath("/api/h5/abc-123_X/prompt")).toBe("abc-123_X");
    expect(parseH5ApiPath("/api/h5/abc-123_X")).toBe("abc-123_X");
  });

  it("rejects other paths and malformed slugs", () => {
    expect(parseH5ApiPath("/api/h5/")).toBeNull();
    expect(parseH5ApiPath("/api/h5/a.b/prompt")).toBeNull();
    expect(parseH5ApiPath("/h5/a")).toBeNull();
    expect(parseH5ApiPath("/api/open/status")).toBeNull();
  });
});

describe("path predicates", () => {
  it("tells the page and data prefixes apart", () => {
    expect(isH5PagePath("/h5/a")).toBe(true);
    expect(isH5PagePath("/api/h5/a")).toBe(false);
    expect(isH5ApiPath("/api/h5/a/status")).toBe(true);
    expect(isH5ApiPath("/h5/a")).toBe(false);
  });
});

describe("h5IframeSnippet", () => {
  it("points the iframe at the H5 route on the given origin", () => {
    const snippet = h5IframeSnippet("http://192.168.1.5:3000", "slug-1");

    expect(snippet.startsWith("<iframe")).toBe(true);
    expect(snippet.endsWith("</iframe>")).toBe(true);
    expect(snippet).toContain(`src="http://192.168.1.5:3000/h5/slug-1"`);
  });

  it("does not double the slash when the origin ends with one", () => {
    expect(h5IframeSnippet("http://localhost:3000/", "slug-1")).toContain(
      `src="http://localhost:3000/h5/slug-1"`,
    );
  });
});
