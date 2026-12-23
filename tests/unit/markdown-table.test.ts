// @vitest-environment jsdom
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownTable } from "@/components/chat/message-view/MarkdownTable";
import { BlockView } from "@/components/chat/message-view/blocks";
import { I18nProvider } from "@/hooks/useI18n";
import { tableToCsv, tableToTsv } from "@/lib/shared/markdown-table";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("tableToTsv", () => {
  it("joins cells with tabs and rows with newlines", () => {
    expect(
      tableToTsv([
        ["Name", "Age"],
        ["Ada", "36"],
      ]),
    ).toBe("Name\tAge\nAda\t36");
  });

  it("flattens whitespace inside a cell so a stale tab cannot shift the columns", () => {
    expect(tableToTsv([["a\tb", " line  one \n line two "]])).toBe("a b\tline one line two");
  });
});

describe("tableToCsv", () => {
  it("quotes only the cells that carry a comma, a quote or a newline", () => {
    expect(
      tableToCsv([
        ["Name", "Note"],
        ["Ada", 'said "hi", then left'],
        ["Bob", "two\nlines"],
      ]),
    ).toBe('Name,Note\r\nAda,"said ""hi"", then left"\r\nBob,"two\nlines"');
  });
});

const rows: ReactNode = createElement(
  Fragment,
  null,
  createElement(
    "thead",
    null,
    createElement(
      "tr",
      null,
      createElement("th", null, "Name"),
      createElement("th", null, "Note"),
      createElement("th", null, "Icon"),
    ),
  ),
  createElement(
    "tbody",
    null,
    createElement(
      "tr",
      null,
      createElement("td", null, "Ada"),
      createElement("td", null, "first"),
      createElement("td", null, createElement("img", { alt: "logo" })),
    ),
  ),
);
let container: HTMLDivElement;
let root: Root;
let written: string[];
let blobs: Blob[];

function button(label: string): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!found) throw new Error(`button not rendered: ${label}`);
  return found;
}

beforeEach(async () => {
  written = [];
  blobs = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (value: string) => {
        written.push(value);
      },
    },
  });
  URL.createObjectURL = (blob: Blob) => {
    blobs.push(blob);
    return "blob:table";
  };
  URL.revokeObjectURL = () => {};
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(I18nProvider, null, createElement(MarkdownTable, null, rows)));
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("MarkdownTable toolbar", () => {
  it("offers copy and CSV export for the rendered table", () => {
    expect(button("Copy").tagName).toBe("BUTTON");
    expect(button("Export CSV").tagName).toBe("BUTTON");
  });

  it("copies the visible cells as TSV", async () => {
    await act(async () => {
      button("Copy").click();
    });
    expect(written).toEqual(["Name\tNote\tIcon\nAda\tfirst\tlogo"]);
  });

  it("exports the visible cells as a CSV file with a byte order mark", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await act(async () => {
      button("Export CSV").click();
    });
    click.mockRestore();
    expect(blobs).toHaveLength(1);
    expect(await blobs[0].text()).toBe("Name,Note,Icon\r\nAda,first,logo");
    const bytes = new Uint8Array(await blobs[0].arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
  });
});

describe("markdown table rendering", () => {
  it("wraps a table that arrives through the markdown pipeline", () => {
    const html = renderToStaticMarkup(
      createElement(
        I18nProvider,
        null,
        createElement(BlockView, { block: { type: "text", text: "| Name |\n| --- |\n| Ada |" } }),
      ),
    );
    expect(html).toContain('class="markdown-table"');
    expect(html).toContain('class="markdown-table-scroll"');
    expect(html).toContain("Export CSV");
  });
});
