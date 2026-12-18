// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BlockView } from "@/components/chat/message-view/blocks";
import { I18nProvider } from "@/hooks/useI18n";
import type { ToolCallContent, ToolResultMessage } from "@/lib/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const CALL: ToolCallContent = {
  type: "toolCall",
  toolCallId: "call-1",
  toolName: "tool_search",
  input: { query: "notes tools", limit: 2 },
} as unknown as ToolCallContent;

const LOADED_TEXT = [
  "Loaded 2 tools. They are available from your next call:",
  "- mcp__notes__create: Create a note in the notes store",
  "- lazy_docs: Look up documentation pages",
].join("\n");

function result(text: string, details?: unknown, extra?: Partial<ToolResultMessage>): ToolResultMessage {
  return {
    role: "toolResult",
    toolCallId: "call-1",
    content: [{ type: "text", text }],
    ...(details !== undefined ? { details } : {}),
    ...extra,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.localStorage.clear();
});

async function renderCall(toolResult: ToolResultMessage, locale: "en" | "zh" = "en"): Promise<void> {
  window.localStorage.setItem("pi-locale", locale);
  act(() => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(BlockView, {
          block: CALL,
          toolResults: new Map([[toolResult.toolCallId, toolResult]]),
          cwd: "/repo",
        }),
      ),
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
}

async function expandRow(): Promise<void> {
  const row = container.querySelector<HTMLElement>(".tool-row");
  expect(row).not.toBeNull();
  await act(async () => {
    row?.click();
  });
}

function text(): string {
  return container.textContent ?? "";
}

describe("the tool_search tool call block", () => {
  it("summarizes the query and lists the loaded tools and result text when expanded", async () => {
    await renderCall(result(LOADED_TEXT, { loaded: ["mcp__notes__create", "lazy_docs"] }));

    expect(text()).toContain("Tool search");
    expect(text()).toContain("notes tools");
    expect(text()).not.toContain("mcp__notes__create");

    await expandRow();

    expect(text()).toContain("Loaded tools");
    expect(text()).toContain("mcp__notes__create");
    expect(text()).toContain("lazy_docs");
    expect(text()).toContain(LOADED_TEXT);
  });

  it("shows the no-match result without a loaded tools list", async () => {
    await renderCall(result("No matching tools found.", { loaded: [] }));

    await expandRow();

    expect(text()).toContain("No matching tools found.");
    expect(text()).not.toContain("Loaded tools");
  });

  it("renders the labels in Chinese", async () => {
    await renderCall(result(LOADED_TEXT, { loaded: ["mcp__notes__create", "lazy_docs"] }), "zh");

    expect(text()).toContain("工具搜索");
    await expandRow();

    expect(text()).toContain("已加载工具");
    expect(text()).toContain("mcp__notes__create");
  });
});
