// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileExplorer } from "@/components/files/FileExplorer";
import { I18nProvider } from "@/hooks/useI18n";
import type { FileAccess } from "@/lib/client/file-access";

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: () => {} }) }));
vi.mock("@/components/ui/ContextMenu", () => ({
  useContextMenu: () => ({ open: () => {}, close: () => {} }),
}));

const CWD = "/workspace";

const TREE: Record<string, { name: string; isDir: boolean }[]> = {
  [CWD]: [{ name: "src", isDir: true }],
  [`${CWD}/src`]: [{ name: "nested", isDir: true }],
  [`${CWD}/src/nested`]: [{ name: "deep.ts", isDir: false }],
};

const stubAccess = vi.hoisted(
  (): (() => FileAccess) =>
    () => ({
      readOnly: false,
      async listDir(dirPath) {
        return (TREE[dirPath] ?? []).map((entry) => ({
          ...entry,
          size: 1,
          modified: "2026-01-01T00:00:00.000Z",
        }));
      },
      async statPath() {
        return null;
      },
      async readText() {
        return { content: "", size: 0 };
      },
      async writeText() {},
      readUrl: () => "",
      watchUrl: () => null,
      async loadFileDiff() {
        return { diff: null, truncated: false };
      },
      async readHeadText() {
        return null;
      },
      async loadGitStatus() {
        return null;
      },
    }),
);

vi.mock("@/components/files/FileAccessProvider", () => {
  const access = stubAccess();
  return { useFileAccess: () => access };
});

let container: HTMLDivElement;
let root: Root;
let scrolled: Element[];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  scrolled = [];
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
    scrolled.push(this);
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(
  activeFilePath: string | null,
  reveal: { path: string; nonce: number } | null = null,
): Promise<void> {
  await act(async () => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(FileExplorer, {
          cwd: CWD,
          onOpenFile: () => {},
          activeFilePath,
          reveal,
        }),
      ),
    );
  });
  await act(async () => {});
}

function dirLabels(): string[] {
  return Array.from(container.querySelectorAll("div"))
    .map((el) => el.textContent ?? "")
    .filter((text) => text === "src" || text === "nested");
}

function rowLabels(): string[] {
  return Array.from(container.querySelectorAll("span"))
    .map((el) => el.textContent ?? "")
    .filter((text) => text.endsWith(".ts"));
}

describe("file explorer reveal", () => {
  it("scrolls the open file into view, expanding its folders", async () => {
    await render(`${CWD}/src/nested/deep.ts`);

    expect(rowLabels()).toContain("deep.ts");
    expect(scrolled.some((el) => el.textContent?.includes("deep.ts"))).toBe(true);
  });

  it("leaves the scroll position alone when no file is open", async () => {
    await render(null);

    expect(scrolled).toEqual([]);
  });

  it("reveals a directory by expanding it and scrolling to its row", async () => {
    await render(null, { path: `${CWD}/src`, nonce: 1 });

    expect(dirLabels()).toContain("src");
    expect(dirLabels()).toContain("nested");
    expect(scrolled.some((el) => el.textContent === "src")).toBe(true);
  });

  it("scrolls again when the same directory is revealed a second time", async () => {
    await render(null, { path: `${CWD}/src`, nonce: 1 });
    scrolled = [];

    await render(null, { path: `${CWD}/src`, nonce: 2 });

    expect(scrolled.some((el) => el.textContent === "src")).toBe(true);
  });
});
