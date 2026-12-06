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
      deletionZones: [{ afterLineNumber: 0, gutterLine: 1, lines: ["a"] }],
    });
  });

  it("plans a zone after the last surviving line for a trailing deletion", () => {
    expect(planDiffDecorations("a\nb\nc\n", "a\nb\n")).toEqual({
      addLineNumbers: [],
      deletionZones: [{ afterLineNumber: 2, gutterLine: 2, lines: ["c"] }],
    });
  });

  it("plans zones before the first line when the file is emptied", () => {
    expect(planDiffDecorations("a\nb\n", "")).toEqual({
      addLineNumbers: [],
      deletionZones: [{ afterLineNumber: 0, gutterLine: 1, lines: ["a", "b"] }],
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
      deletionZones: [{ afterLineNumber: 1, gutterLine: 1, lines: ["b"] }],
    });
  });

  it("keeps the gutter bar on the first line for a zone above it", () => {
    const [zone] = planDiffDecorations("a\nb\n", "b\n").deletionZones;

    expect(zone.afterLineNumber).toBe(0);
    expect(zone.gutterLine).toBe(1);
  });

  it("keeps an emptied file's gutter bar on an existing line", () => {
    const [zone] = planDiffDecorations("a\n", "").deletionZones;

    expect(zone.afterLineNumber).toBe(0);
    expect(zone.gutterLine).toBe(1);
  });

  it("aligns the gutter bar with the zone anchor below the first line", () => {
    const [zone] = planDiffDecorations("a\nb\nc\n", "a\nc\n").deletionZones;

    expect(zone.afterLineNumber).toBe(1);
    expect(zone.gutterLine).toBe(1);
  });
});

describe("planDiffDecorations without a usable baseline", () => {
  it("plans nothing when the baseline is missing", () => {
    expect(planDiffDecorations(null, "a\nb\n")).toEqual({
      addLineNumbers: [],
      deletionZones: [],
    });
  });

  it("plans nothing for an untracked empty file with no baseline", () => {
    expect(planDiffDecorations(null, "")).toEqual({
      addLineNumbers: [],
      deletionZones: [],
    });
  });
});

describe("planDiffDecorations beyond the diff size limit", () => {
  it("plans nothing instead of throwing when the file is too large to diff", () => {
    const base = Array.from({ length: 2500 }, (_, i) => `line ${i}`).join("\n");
    const current = Array.from({ length: 3000 }, (_, i) => `changed ${i}`).join("\n");

    expect(planDiffDecorations(base, current)).toEqual({
      addLineNumbers: [],
      deletionZones: [],
    });
  });

  it("plans nothing once the file is emptied and emptied again", () => {
    expect(planDiffDecorations("", "")).toEqual({
      addLineNumbers: [],
      deletionZones: [],
    });
  });
});
