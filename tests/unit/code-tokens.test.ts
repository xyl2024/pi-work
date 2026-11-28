import { describe, expect, it } from "vitest";
import { isValidElement, type ReactNode } from "react";
import { highlightDiffLines, highlightLines } from "@/components/renderers/CodeTokens";

function colorOf(node: ReactNode): string | undefined {
  if (!isValidElement<{ style?: { color?: string } }>(node)) return undefined;
  return node.props.style?.color;
}

function colorsOf(nodes: ReactNode[] | undefined): (string | undefined)[] {
  return (nodes ?? []).map((node) => colorOf(node));
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map((child) => textOf(child)).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

describe("highlightLines", () => {
  it("returns plain text for unregistered languages", () => {
    expect(highlightLines(["const a = 1;"], "text")).toEqual([["const a = 1;"]]);
    expect(highlightLines(["const a = 1;"], "not-a-language")).toEqual([["const a = 1;"]]);
  });

  it("keeps one row per input line", () => {
    const rows = highlightLines(["const a = 1;", "", "const b = 2;"], "typescript");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual([]);
  });

  it("colors keywords with the shared token variable", () => {
    const rows = highlightLines(["const a = 1;"], "typescript");
    expect(colorsOf(rows[0])).toContain("var(--code-keyword)");
  });

  it("keeps trailing lines when one row carries a newline", () => {
    const rows = highlightLines(["const a = 1;\nconst b = 2;"], "typescript");
    expect(rows).toHaveLength(1);
    expect(textOf(rows[0])).toContain("const b = 2;");
  });

  it("splits a multi-line comment across rows without losing its color", () => {
    const rows = highlightLines(["/* one", "two */", "const a = 1;"], "typescript");
    expect(colorsOf(rows[0])).toContain("var(--code-comment)");
    expect(colorsOf(rows[1])).toContain("var(--code-comment)");
    expect(colorsOf(rows[2])).toContain("var(--code-keyword)");
  });
});

describe("highlightDiffLines", () => {
  it("returns plain text for unregistered languages", () => {
    expect(highlightDiffLines(["a", "b"], ["add", "del"], "text")).toEqual([["a"], ["b"]]);
  });

  it("keeps a multi-line string inside one contiguous added group", () => {
    const rows = highlightDiffLines(
      ["const t = `one", "two", "three`;"],
      ["add", "add", "add"],
      "typescript",
    );
    rows.forEach((row) => {
      expect(colorsOf(row)).toContain("var(--code-string)");
    });
    expect(colorsOf(rows[0])).toContain("var(--code-keyword)");
  });

  it("starts a new group when the side changes", () => {
    const rows = highlightDiffLines(
      ["const a = 1;", "const b = 2;", "const c = 3;"],
      ["add", "del", "add"],
      "typescript",
    );
    expect(rows).toHaveLength(3);
    rows.forEach((row) => {
      expect(colorsOf(row)).toContain("var(--code-keyword)");
    });
  });
});

describe("registered languages", () => {
  it("highlights toml keys and strings", () => {
    const rows = highlightLines(['name = "pi"'], "toml");
    expect(colorsOf(rows[0])).toContain("var(--code-string)");
  });

  it("highlights dockerfile through the dockerfile alias", () => {
    const rows = highlightLines(["FROM node:22"], "dockerfile");
    expect(colorsOf(rows[0])).toContain("var(--code-keyword)");
  });

  it("highlights tsx tags", () => {
    const rows = highlightLines(["const a = <div className=\"x\" />;"], "tsx");
    expect(colorsOf(rows[0])).toContain("var(--code-tag)");
  });
});
