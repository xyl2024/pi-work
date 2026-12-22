import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const PRODUCT_DIRS = ["app/", "components/", "hooks/", "lib/"];
const NATIVE_TITLE_ALLOWED_TAGS = new Set(["iframe"]);

type NativeTitle = { line: number; tag: string };

function nativeTitlesIn(source: string): NativeTitle[] {
  const file = ts.createSourceFile("source.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: NativeTitle[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node) && node.name.getText() === "title") {
      const element = node.parent.parent;
      if (ts.isJsxOpeningElement(element) || ts.isJsxSelfClosingElement(element)) {
        const tag = element.tagName.getText();
        if (/^[a-z]/.test(tag) && !NATIVE_TITLE_ALLOWED_TAGS.has(tag)) {
          found.push({ line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1, tag });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function productSources(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot, encoding: "utf8" })
    .split("\0")
    .filter((file) => file.endsWith(".tsx") && PRODUCT_DIRS.some((dir) => file.startsWith(dir)));
}

describe("nativeTitlesIn", () => {
  it("reports title on intrinsic elements", () => {
    const source = [
      "export function View() {",
      "  return (",
      "    <div>",
      '      <button title="Close">x</button>',
      "      <span title={label} />",
      "    </div>",
      "  );",
      "}",
    ].join("\n");

    expect(nativeTitlesIn(source)).toEqual([
      { line: 4, tag: "button" },
      { line: 5, tag: "span" },
    ]);
  });

  it("ignores component props and iframe titles", () => {
    const source = [
      "export function View() {",
      "  return (",
      '    <SettingsRow title="Branch">',
      '      <iframe title="Browser" src="/x" />',
      "    </SettingsRow>",
      "  );",
      "}",
    ].join("\n");

    expect(nativeTitlesIn(source)).toEqual([]);
  });
});

describe("product sources", () => {
  it("carry hover text only through the Tooltip component", () => {
    const offenders: string[] = [];

    for (const file of productSources()) {
      const fullPath = path.join(repoRoot, file);
      if (!existsSync(fullPath)) continue;
      const source = readFileSync(fullPath, "utf8");
      for (const found of nativeTitlesIn(source)) offenders.push(`${file}:${found.line} <${found.tag} title>`);
    }

    expect(offenders).toEqual([]);
  });
});
