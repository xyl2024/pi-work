import { describe, expect, it } from "vitest";
import { h5IframeSnippet, h5Path, parseH5Path } from "@/lib/shared/h5-link";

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
