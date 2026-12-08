// @vitest-environment jsdom

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { MemoryDigestPage } from "@/components/panels/memory/MemoryDigestPage";
import { MemoryList } from "@/components/panels/memory/MemoryList";
import { memoryPanel } from "@/lib/client/memory-panel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  memoryPanel.release();
});

async function render(element: ReactElement): Promise<string> {
  await act(async () => {
    root.render(createElement(I18nProvider, null, element));
  });
  return container.textContent ?? "";
}

const NOTES = [
  {
    file: "memory-budget.md",
    title: "内存是唯一瓶颈",
    summary: "8G 内存，重活先看内存",
    scope: "machine",
    state: "verified" as const,
    checked: "2026-12-06",
    pinned: false,
    archived: false,
  },
  {
    file: "old.md",
    title: "旧结论",
    summary: "已经推翻",
    scope: "user",
    state: "refuted" as const,
    checked: null,
    pinned: false,
    archived: true,
  },
];

describe("the memory digest preview", () => {
  it("lists every injected line and says how many were cut by the budget", async () => {
    memoryPanel.patch({
      loaded: true,
      digest: { lines: ["- 内存是唯一瓶颈 — 8G 内存，重活先看内存（machine，2026-12-06）"], omitted: 2 },
    });

    const text = await render(createElement(MemoryDigestPage));

    expect(text).toContain("What the next session reads");
    expect(text).toContain("- 内存是唯一瓶颈 — 8G 内存，重活先看内存（machine，2026-12-06）");
    expect(text).toContain("2 more notes are not listed");
    expect(text).toContain("edits show up in the next session");
    expect(text).not.toContain("Index");
  });

  it("says nothing is injected when there is no note yet", async () => {
    memoryPanel.patch({ loaded: true, digest: { lines: [], omitted: 0 } });

    const text = await render(createElement(MemoryDigestPage));

    expect(text).toContain("nothing is injected");
    expect(text).not.toContain("more notes are not listed");
  });
});

describe("the memory note list", () => {
  it("shows title, summary, scope and checked date and keeps the archive out", async () => {
    memoryPanel.patch({
      loaded: true,
      notes: NOTES.filter((note) => !note.archived),
      archivedNotes: NOTES.filter((note) => note.archived),
    });

    const text = await render(createElement(MemoryList, { onOpenSettings: () => {} }));

    expect(text).toContain("内存是唯一瓶颈");
    expect(text).toContain("8G 内存，重活先看内存");
    expect(text).toContain("Machine scope");
    expect(text).toContain("2026-12-06");
    expect(text).toContain("1 notes");
    expect(text).not.toContain("旧结论");
    expect(text).not.toContain("Index");
  });

  it("shows the archived notes once the archive is asked for", async () => {
    memoryPanel.patch({
      loaded: true,
      notes: NOTES.filter((note) => !note.archived),
      archivedNotes: NOTES.filter((note) => note.archived),
      archivedView: true,
    });

    const text = await render(createElement(MemoryList, { onOpenSettings: () => {} }));

    expect(text).toContain("旧结论");
    expect(text).not.toContain("内存是唯一瓶颈");
  });
});
