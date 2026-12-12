import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio, relativeLuminance } from "@/lib/shared/wcag-contrast";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const css = readFileSync(path.join(repoRoot, "app/globals.css"), "utf8");
const AA_TEXT_MIN = 4.5;

describe("relativeLuminance", () => {
  it("reads white as full and black as none", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
  });

  it("linearizes mid grays the wcag way", () => {
    expect(relativeLuminance("#777777")).toBeCloseTo(0.1845, 4);
    expect(relativeLuminance("#808080")).toBeCloseTo(0.2159, 4);
  });

  it("accepts short hex and either case", () => {
    expect(relativeLuminance("#fff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 5);
  });

  it("refuses anything that is not a hex color", () => {
    expect(() => relativeLuminance("white")).toThrow();
    expect(() => relativeLuminance("#ffff")).toThrow();
  });
});

describe("contrastRatio", () => {
  it("puts black on white at the maximum", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
  });

  it("puts a color against itself at one", () => {
    expect(contrastRatio("#686f76", "#686f76")).toBeCloseTo(1, 5);
  });

  it("does not care about the argument order", () => {
    expect(contrastRatio("#686f76", "#f2f3f5")).toBeCloseTo(contrastRatio("#f2f3f5", "#686f76"), 10);
  });

  it("keeps the aa boundary gray at the value wcag names", () => {
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });
});

describe("text tier tokens", () => {
  it("declares a faint tier in both themes", () => {
    expect(themeTokens("light").has("--text-faint")).toBe(true);
    expect(themeTokens("dark").has("--text-faint")).toBe(true);
  });

  it("keeps the faint tier above aa on the app surface and on the card surface, in both themes", () => {
    const offenders = (["light", "dark"] as const).flatMap((theme) => {
      const tokens = themeTokens(theme);
      return ["--bg-app", "--bg"].flatMap((surface) => {
        const ratio = contrastRatio(literal(tokens, "--text-faint"), literal(tokens, surface));
        return ratio >= AA_TEXT_MIN ? [] : [`${theme} ${surface} ${ratio.toFixed(2)}`];
      });
    });

    expect(offenders).toEqual([]);
  });
});

function themeBlock(theme: "light" | "dark"): string {
  const selector = `.theme-${theme}`;
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`missing ${selector}`);
  return css.slice(start, css.indexOf("\n}", start));
}

function themeTokens(theme: "light" | "dark"): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of themeBlock(theme).matchAll(/(--[\w-]+):\s*([^;]+);/g)) tokens.set(match[1], match[2].trim());
  return tokens;
}

function literal(tokens: Map<string, string>, name: string): string {
  const value = tokens.get(name);
  if (!value || !value.startsWith("#")) throw new Error(`${name} is not a literal hex in this theme: ${value}`);
  return value;
}
