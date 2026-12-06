import { describe, expect, it } from "vitest";
import { planDiffDecorations } from "@/lib/shared/diff-decoration-plan";

describe("planDiffDecorations", () => {
  it("plans a green line for an insertion", () => {
    expect(planDiffDecorations("a\nb\n", "a\nx\nb\n")).toEqual({
      addLineNumbers: [2],
      deletionZones: [],
    });
  });

  it("plans a zone before the first line when the top lines are deleted", () => {
    expect(planDiffDecorations("a\nb\n", "b\n")).toEqual({
      addLineNumbers: [],
      deletionZones: [{ afterLineNumber: 0, lines: ["a"] }],
    });
  });

  it("plans a zone after the last surviving line for a trailing deletion", () => {
    expect(planDiffDecorations("a\nb\nc\n", "a\nb\n")).toEqual({
      addLineNumbers: [],
      deletionZones: [{ afterLineNumber: 2, lines: ["c"] }],
    });
  });

  it("plans zones before the first line when the file is emptied", () => {
    expect(planDiffDecorations("a\nb\n", "")).toEqual({
      addLineNumbers: [],
      deletionZones: [{ afterLineNumber: 0, lines: ["a", "b"] }],
    });
  });

  it("plans nothing when the text is unchanged", () => {
    expect(planDiffDecorations("a\nb\n", "a\nb\n")).toEqual({
      addLineNumbers: [],
      deletionZones: [],
    });
  });

  it("plans every line as added against an empty baseline", () => {
    expect(planDiffDecorations("", "a\nb\n")).toEqual({
      addLineNumbers: [1, 2],
      deletionZones: [],
    });
  });

  it("plans a replacement as added lines plus one zone at the previous line", () => {
    expect(planDiffDecorations("a\nb\nc\n", "a\nB\nc\n")).toEqual({
      addLineNumbers: [2],
      deletionZones: [{ afterLineNumber: 1, lines: ["b"] }],
    });
  });
});
