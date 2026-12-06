import { describe, expect, it } from "vitest";
import { computeLineDiff, LINE_DIFF_MAX_CELLS } from "@/lib/shared/line-diff";

const empty = { addedLines: [], deletions: [] };

describe("computeLineDiff", () => {
  it("marks an inserted line as added at its 1-based line number", () => {
    const result = computeLineDiff("a\nb\n", "a\nx\nb\n");
    expect(result.addedLines).toEqual([2]);
    expect(result.deletions).toEqual([]);
  });

  it("marks an appended line as added", () => {
    expect(computeLineDiff("a\nb\n", "a\nb\nc\n").addedLines).toEqual([3]);
  });

  it("reports a deleted line with the anchor it follows", () => {
    expect(computeLineDiff("a\nb\nc\n", "a\nc\n")).toEqual({
      addedLines: [],
      deletions: [{ anchor: 1, lines: ["b"] }],
    });
  });

  it("anchors a deletion at zero when lines are removed from the top", () => {
    expect(computeLineDiff("a\nb\n", "b\n")).toEqual({
      addedLines: [],
      deletions: [{ anchor: 0, lines: ["a"] }],
    });
  });

  it("anchors a trailing deletion after the last surviving line", () => {
    expect(computeLineDiff("a\nb\nc\n", "a\nb\n")).toEqual({
      addedLines: [],
      deletions: [{ anchor: 2, lines: ["c"] }],
    });
  });

  it("pairs an in-line replacement into added lines and one deletion block", () => {
    expect(computeLineDiff("a\nb\nc\nd\ne\n", "a\nB\nC\nd\ne\n")).toEqual({
      addedLines: [2, 3],
      deletions: [{ anchor: 1, lines: ["b", "c"] }],
    });
  });

  it("keeps separate change blocks apart", () => {
    expect(computeLineDiff("a\nb\nc\nd\ne\nf\n", "a\nB\nc\nd\nE\nf\n")).toEqual({
      addedLines: [2, 5],
      deletions: [
        { anchor: 1, lines: ["b"] },
        { anchor: 4, lines: ["e"] },
      ],
    });
  });

  it("anchors a deletion block in the middle at the previous current line", () => {
    expect(computeLineDiff("a\nb\nc\nd\n", "a\nd\n")).toEqual({
      addedLines: [],
      deletions: [{ anchor: 1, lines: ["b", "c"] }],
    });
  });

  it("treats an empty baseline as a whole file addition", () => {
    expect(computeLineDiff("", "x\ny\n")).toEqual({
      addedLines: [1, 2],
      deletions: [],
    });
  });

  it("treats an emptied file as one deletion block at the start", () => {
    expect(computeLineDiff("x\ny\n", "")).toEqual({
      addedLines: [],
      deletions: [{ anchor: 0, lines: ["x", "y"] }],
    });
  });

  it("returns nothing for two empty texts", () => {
    expect(computeLineDiff("", "")).toEqual(empty);
  });

  it("returns nothing for identical texts", () => {
    expect(computeLineDiff("a\nb\nc\n", "a\nb\nc\n")).toEqual(empty);
  });

  it("ignores CRLF differences", () => {
    expect(computeLineDiff("a\r\nb\r\n", "a\nb\n")).toEqual(empty);
  });

  it("still finds changes when line endings differ", () => {
    expect(computeLineDiff("a\r\nb\r\n", "a\nB\n")).toEqual({
      addedLines: [2],
      deletions: [{ anchor: 1, lines: ["b"] }],
    });
  });

  it("ignores a trailing newline difference", () => {
    expect(computeLineDiff("a\nb\n", "a\nb")).toEqual(empty);
    expect(computeLineDiff("a\nb", "a\nb\n")).toEqual(empty);
  });

  it("keeps blank lines meaningful", () => {
    expect(computeLineDiff("a\n\nb\n", "a\nb\n")).toEqual({
      addedLines: [],
      deletions: [{ anchor: 1, lines: [""] }],
    });
  });

  it("returns an empty result instead of throwing beyond the size limit", () => {
    expect(LINE_DIFF_MAX_CELLS).toBeLessThan(2000 * 3000);
    const base = Array.from({ length: 2000 }, (_, i) => `base ${i}`).join("\n");
    const current = Array.from({ length: 3000 }, (_, i) => `cur ${i}`).join("\n");
    expect(computeLineDiff(base, current)).toEqual(empty);
  });
});
