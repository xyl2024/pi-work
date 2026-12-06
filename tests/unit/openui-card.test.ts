// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BlockView } from "@/components/chat/message-view/blocks";
import { I18nProvider } from "@/hooks/useI18n";
import type { ToolCallContent } from "@/lib/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const PROGRAM = [
  "root = Stack([title, actions])",
  'title = TextContent("Deploy summary")',
  'actions = Buttons([Button("Deploy to staging")])',
].join("\n");

function uiCall(input: Record<string, unknown>): ToolCallContent {
  return {
    type: "toolCall",
    toolCallId: "call-1",
    toolName: "pi-work_ui",
    input,
  } as unknown as ToolCallContent;
}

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

async function settle(): Promise<void> {
  for (let tick = 0; tick < 100; tick += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    if (container.querySelector("[data-openui-card]") !== null && container.textContent !== "") break;
  }
}

async function mount(block: ToolCallContent, isStreaming = false): Promise<void> {
  await act(async () => {
    root.render(createElement(I18nProvider, null, createElement(BlockView, { block, isStreaming })));
  });
  await settle();
}

describe("the pi-work_ui render call", () => {
  it("shows the submitted interface instead of a tool row", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }));

    expect(container.textContent).toContain("Deploy summary");
    expect(container.textContent).toContain("Deploy to staging");
    expect(container.textContent).not.toContain("pi-work_ui");
  });

  it("keeps a plain tool row for the other actions", async () => {
    await mount(uiCall({ action: "list" }));

    expect(container.textContent).not.toContain("Deploy summary");
    expect(container.textContent).toContain("pi-work_ui");
  });

  it("keeps a plain tool row for a call that is not the ui tool", async () => {
    await mount({
      type: "toolCall",
      toolCallId: "call-2",
      toolName: "bash",
      input: { action: "render", ui: PROGRAM },
    } as unknown as ToolCallContent);

    expect(container.textContent).not.toContain("Deploy summary");
  });
});

describe("the interface card", () => {
  it("holds a skeleton while a streaming program has nothing to draw yet", async () => {
    await mount(uiCall({ action: "render", ui: "" }), true);

    expect(container.querySelector('[data-openui-card-state="skeleton"]')).not.toBeNull();
  });

  it("survives a program that cannot be drawn", async () => {
    await mount(uiCall({ action: "render", ui: "root = Nope([1])" }));

    expect(container.querySelector('[data-openui-card-state="skeleton"]')).not.toBeNull();
  });
});
