import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) return "";
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  return css.slice(open + 1, close);
}

describe("thinking block scroll region", () => {
  const css = readFileSync(path.join(repoRoot, "app/globals.css"), "utf8");
  const body = ruleBody(css, ".thinking-expanded");

  it("caps the expanded thinking panel at a share of the viewport", () => {
    expect(body).toMatch(/max-height:\s*min\(400px,\s*50vh\)/);
  });

  it("scrolls inside the panel instead of growing the transcript", () => {
    expect(body).toMatch(/overflow-y:\s*auto/);
    expect(body).toMatch(/overscroll-behavior-y:\s*contain/);
    expect(body).toMatch(/scrollbar-gutter:\s*stable/);
  });
});
