// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DiffBlock } from "@/components/renderers/DiffBlock";
import { I18nProvider } from "@/hooks/useI18n";

const patch = [
  "diff --git a/src/a.ts b/src/a.ts",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -1,2 +1,2 @@",
  " const keep = 1;",
  "-const before = 2;",
  "+const after = 'x';",
].join("\n");

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(code: string) {
  await act(async () => {
    root.render(createElement(I18nProvider, null, createElement(DiffBlock, { code })));
  });
  await act(async () => {});
}

describe("DiffBlock syntax highlighting", () => {
  it("colors diff lines with the shared token variables", async () => {
    await render(patch);
    expect(container.innerHTML).toContain("var(--code-keyword)");
    expect(container.innerHTML).toContain("var(--code-string)");
  });

  it("keeps the code text readable on every line", async () => {
    await render(patch);
    const text = container.textContent ?? "";
    expect(text).toContain("const keep = 1;");
    expect(text).toContain("const before = 2;");
    expect(text).toContain("const after = 'x';");
  });

  it("renders unregistered languages as plain text", async () => {
    await render(patch.replace(/a\.ts/g, "a.unknownext"));
    expect(container.innerHTML).not.toContain("var(--code-keyword)");
    expect(container.textContent ?? "").toContain("const after = 'x';");
  });
});
